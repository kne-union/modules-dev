const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_FILES = 5000;
const ID_PATTERN = /^[a-z0-9-]+$/i;
const DETAIL_DIRS = ['modules-dev-requests', 'modules-dev-actions'];

// Each dev server owns a directory named by its pid, so servers never delete each other's files.
const cacheDir = (name = 'modules-dev-requests') => path.join(os.tmpdir(), name, String(process.pid));

const prune = dir => {
    let names = [];
    try {
        names = fs.readdirSync(dir).filter(name => name.endsWith('.json'));
    } catch (error) {
        return;
    }
    if (names.length <= MAX_FILES) {
        return;
    }
    const files = names.map(name => {
        const file = path.join(dir, name);
        let mtime = 0;
        try {
            mtime = fs.statSync(file).mtimeMs;
        } catch (error) {
            mtime = 0;
        }
        return {file, mtime};
    }).sort((left, right) => left.mtime - right.mtime);
    files.slice(0, files.length - MAX_FILES).forEach(item => {
        try {
            fs.unlinkSync(item.file);
        } catch (error) {
            // A stale detail file must not break later requests.
        }
    });
};

const writeDetail = (dirName, detail) => {
    const dir = cacheDir(dirName);
    fs.mkdirSync(dir, {recursive: true, mode: 0o700});
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
    const file = path.join(dir, `${id}.json`);
    fs.writeFileSync(file, JSON.stringify(detail == null ? {} : detail), {mode: 0o600});
    prune(dir);
    return file;
};

const writeRequestDetail = detail => writeDetail('modules-dev-requests', detail);

const writeActionDetail = detail => writeDetail('modules-dev-actions', detail);

const readDetailFile = (dirName, id) => {
    const dir = path.resolve(cacheDir(dirName));
    const file = path.resolve(dir, `${id}.json`);
    if (file !== path.join(dir, `${id}.json`) || !file.startsWith(dir + path.sep)) {
        throw new Error('Invalid request detail');
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
};

const readRequestDetail = id => {
    const key = String(id || '');
    if (!ID_PATTERN.test(key)) {
        throw new Error('Invalid request detail');
    }
    let lastError = null;
    for (const dirName of DETAIL_DIRS) {
        try {
            return readDetailFile(dirName, key);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError || new Error('Invalid request detail');
};

const detailIdFromPath = file => {
    const base = path.basename(String(file || ''));
    return base.endsWith('.json') ? base.slice(0, -5) : '';
};

const deleteDetailFile = file => {
    const resolved = path.resolve(String(file || ''));
    const allowed = DETAIL_DIRS.some(name => {
        const dir = path.resolve(cacheDir(name));
        return resolved.startsWith(dir + path.sep) && resolved.endsWith('.json');
    });
    if (!allowed) {
        return;
    }
    try {
        fs.unlinkSync(resolved);
    } catch (error) {
        // Missing detail files are already gone.
    }
};

const removePath = target => {
    try {
        fs.rmSync(target, {recursive: true, force: true});
    } catch (error) {
        // Cleanup must not block startup or process exit.
    }
};

const clearDetailDirs = () => DETAIL_DIRS.forEach(name => removePath(cacheDir(name)));

const isRunning = pid => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error.code === 'EPERM';
    }
};

// Remove files left by dev servers that were killed before they could clean up.
const clearStaleDetailDirs = () => {
    clearDetailDirs();
    DETAIL_DIRS.forEach(name => {
        const root = path.dirname(cacheDir(name));
        let entries = [];
        try {
            entries = fs.readdirSync(root);
        } catch (error) {
            return;
        }
        entries.filter(entry => entry.endsWith('.json') || (/^\d+$/.test(entry) && !isRunning(Number(entry))))
            .forEach(entry => removePath(path.join(root, entry)));
    });
};

module.exports = {
    cacheDir,
    writeRequestDetail,
    writeActionDetail,
    readRequestDetail,
    detailIdFromPath,
    deleteDetailFile,
    clearDetailDirs,
    clearStaleDetailDirs
};
