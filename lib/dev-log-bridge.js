const {sharedCache} = require('./dev-log-cache');

let attached = false;

const resolveLogBridge = () => {
    try {
        return require(require.resolve('@kne/react-scripts/scripts/utils/logBridge.js', {paths: [process.cwd()]}));
    } catch (error) {
        return null;
    }
};

const readCompileProgress = () => {
    const bridge = resolveLogBridge();
    if (!bridge || typeof bridge.getCompileProgress !== 'function') {
        return null;
    }
    return bridge.getCompileProgress();
};

const attachReactScriptsBridge = (cache = sharedCache) => {
    if (attached) {
        return false;
    }
    const bridge = resolveLogBridge();
    if (!bridge || typeof bridge.subscribe !== 'function') {
        return false;
    }
    attached = true;
    bridge.subscribe(record => {
        cache.push(record);
    });
    return true;
};

module.exports = {
    attachReactScriptsBridge,
    resolveLogBridge,
    readCompileProgress
};
