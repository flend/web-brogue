const { expect } = require('chai');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const _ = require('underscore');
const { JSDOM } = require('jsdom');
const config = require('../config');
const Game = require('../brogue/brogue-interface');

const root = path.resolve(__dirname, '../..');
const current = ['BROGUECEV160', 'RAPIDBROGUEV180', 'BULLETBROGUEV130'];
const previous = ['BROGUECEV151', 'RAPIDBROGUEV171', 'BULLETBROGUEV121'];
const waitFor = async predicate => {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
        if (Date.now() > deadline) throw new Error('Timed out waiting for native game');
        await new Promise(resolve => setTimeout(resolve, 10));
    }
};

// Run without the database hooks with:
// npx mocha --no-config test/variant-release-test.js
// Games run in disposable directories, never in the live game-data tree.
describe('CE 1.16 release transition', function() {
    this.timeout(10000);
    it('renders the new default and highlights while keeping predecessors playable', function() {
        let variants;
        vm.runInNewContext(fs.readFileSync(path.join(root, 'client/variantLookup.js'), 'utf8'), {
            define(deps, factory) { variants = factory().variants; }
        });
        const index = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
        const template = index.match(/<script id="main-menu-template"[^>]*>([\s\S]*?)<\/script>/)[1];
        const menu = JSDOM.fragment(_.template(template)({ loggedIn: true, variants: Object.values(variants) }));
        expect(Object.values(variants).filter(v => v.default).map(v => v.code)).to.deep.equal([config.defaultBrogueVariant]);
        expect(config.defaultBrogueVariant).to.equal(current[0]);
        for (const code of [...current, ...previous]) {
            expect(menu.querySelector('#start-brogue-' + code), code).not.to.equal(null);
            expect(menu.querySelector('#start-brogue-seed-' + code), code).not.to.equal(null);
            const highlighted = menu.querySelector('#start-brogue-' + code).parentElement.querySelector('strong');
            expect(Boolean(highlighted), code).to.equal(current.includes(code));
        }
    });

    it('installs the shared binary with the advertised engine and variant versions', function() {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brogue-version-'));
        try {
            const binary = path.join(root, config.brogueVariants[current[0]].binaryPath);
            const output = execFileSync(binary, ['--version'], { cwd: directory, encoding: 'utf8', timeout: 5000 });
            expect(output).to.include('Brogue version: CE 1.16.0');
            expect(output).to.include('Supports variant (rapid_brogue): RB 1.8.0');
            expect(output).to.include('Supports variant (bullet_brogue): BB 1.3.0');
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    for (const code of [...current, ...previous]) {
        it('starts and exchanges graphics/status messages with ' + code, async function() {
            const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'brogue-release-'));
            const game = new Game('release-test', code, {
                lifecycle: { cpuQuotaPercent: null, killGraceMs: 100, exitDrainMs: 0 }
            });
            game.brogueGameDirectoryPath = () => directory;
            const events = [];
            const statuses = [];
            let cells = 0;
            game.addEventListener(event => events.push(event));
            game.addStatusListener(status => statuses.push(status));
            game.addDataListener(data => { cells += data.length / 10; });
            try {
                game.start({ seed: '123456789' }, 0);
                await waitFor(() => fs.existsSync(path.join(directory, 'server-socket')));
                game.sendRefreshScreenAndInitialiseCommands();
                await waitFor(() => statuses.some(s => s.flag === 2 && s.value === 1));
                expect(cells).to.be.greaterThan(0);
                game.handleIncomingBinaryMessage(Buffer.from([51, 0, 0, 0, 0]), error => { if (error) throw error; });
                await waitFor(() => events.some(e => e.eventId === 5 && e.data1 === 0));
                game.handleIncomingBinaryMessage(Buffer.from([0, 0, 71, 0, 0]), error => { if (error) throw error; });
                await waitFor(() => events.some(e => e.eventId === 5 && e.data1 === 1));
                const binary = path.join(root, config.brogueVariants[code].binaryPath);
                expect(game.brogueChild.spawnargs[0]).to.equal(binary);
                for (const argument of config.brogueVariants[code].customCmdLine || []) {
                    expect(game.brogueChild.spawnargs).to.include(argument);
                }
            } finally {
                game.killBrogue(game);
                await waitFor(() => game.brogueChild === null);
                fs.rmSync(directory, { recursive: true, force: true });
            }
        });
    }
});
