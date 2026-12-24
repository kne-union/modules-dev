const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAMES = ['action', 'request'];

// Kept per project so a dev server restart does not turn recording off.
const switchFile = () => path.join(
    os.tmpdir(),
    'modules-dev-log-switches',
    `${crypto.createHash('sha1').update(process.cwd()).digest('hex')}.json`
);

let switches = null;

const readSwitches = () => {
    if (!switches) {
        let saved = {};
        try {
            saved = JSON.parse(fs.readFileSync(switchFile(), 'utf8')) || {};
        } catch (error) {
            saved = {};
        }
        switches = {};
        NAMES.forEach(name => {
            switches[name] = saved[name] === true;
        });
    }
    return Object.assign({}, switches);
};

const updateSwitches = next => {
    const current = readSwitches();
    NAMES.forEach(name => {
        if (next && typeof next[name] === 'boolean') {
            current[name] = next[name];
        }
    });
    switches = current;
    try {
        fs.mkdirSync(path.dirname(switchFile()), {recursive: true, mode: 0o700});
        fs.writeFileSync(switchFile(), JSON.stringify(current), {mode: 0o600});
    } catch (error) {
        // The switch still works for this dev server.
    }
    return readSwitches();
};

module.exports = {readSwitches, updateSwitches};
