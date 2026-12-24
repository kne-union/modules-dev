const COMPILE_WINDOW_MS = 1000;

const firstLine = message => String(message || '').split('\n')[0];

export const latestCompileErrors = logs => {
    const compiler = (logs || []).filter(item => item && item.source === 'compiler');
    if (!compiler.length) {
        return [];
    }
    const latest = Math.max(...compiler.map(item => Date.parse(item.time) || 0));
    return compiler.filter(item => (Date.parse(item.time) || 0) >= latest - COMPILE_WINDOW_MS && item.level === 'error');
};

export const compileErrorSummary = logs => {
    const errors = latestCompileErrors(logs);
    if (!errors.length) {
        return '';
    }
    const useful = errors.find(item => item.message && item.message !== 'Failed to compile') || errors[0];
    const detail = firstLine(useful.message);
    return detail ? `编译失败：${detail}` : '编译失败';
};

export const runtimeErrorSummary = error => {
    const detail = firstLine(error && error.message ? error.message : error);
    return detail ? `页面报错：${detail}` : '';
};

export const errorFirstLine = firstLine;
