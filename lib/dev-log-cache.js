const DEFAULT_LIMIT = 5000;
const SOURCES = ['frontend', 'backend', 'compiler'];
const LEVELS = ['log', 'warn', 'error'];

const parseTime = (value, name) => {
    if (value === undefined || value === null || value === '') {
        return null;
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new Error(`Invalid ${name}`);
        }
        return value;
    }
    const text = String(value).trim();
    if (!text) {
        return null;
    }
    if (/^\d+$/.test(text)) {
        const numeric = Number(text);
        if (!Number.isFinite(numeric)) {
            throw new Error(`Invalid ${name}`);
        }
        return numeric;
    }
    const parsed = Date.parse(text);
    if (Number.isNaN(parsed)) {
        throw new Error(`Invalid ${name}: ${value}`);
    }
    return parsed;
};

const normalizeRecord = record => {
    const source = SOURCES.includes(record && record.source) ? record.source : 'frontend';
    const level = LEVELS.includes(record && record.level) ? record.level : 'log';
    const item = {
        time: record && record.time ? new Date(record.time).toISOString() : new Date().toISOString(),
        source,
        level,
        message: record && record.message != null ? String(record.message) : ''
    };
    if (Number.isNaN(Date.parse(item.time))) {
        item.time = new Date().toISOString();
    }
    if (record && record.command) {
        item.command = String(record.command);
    }
    return item;
};

const createLogCache = (limit = DEFAULT_LIMIT) => {
    const records = [];
    const listeners = new Set();
    const max = Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_LIMIT;

    const push = record => {
        const item = normalizeRecord(record || {});
        records.push(item);
        while (records.length > max) {
            records.shift();
        }
        listeners.forEach(listener => {
            try {
                listener(item);
            } catch (error) {
                // A subscriber must not break log collection.
            }
        });
        return item;
    };

    const query = (options = {}) => {
        const since = parseTime(options.since, 'since');
        const until = parseTime(options.until, 'until');
        if (options.source && !SOURCES.includes(options.source)) {
            throw new Error(`Invalid source: ${options.source}`);
        }
        if (options.level && !LEVELS.includes(options.level)) {
            throw new Error(`Invalid level: ${options.level}`);
        }
        let size = records.length;
        if (options.limit !== undefined && options.limit !== null && options.limit !== '') {
            size = Number(options.limit);
            if (!Number.isFinite(size) || size < 0) {
                throw new Error('Invalid limit');
            }
        }
        const matched = records.filter(item => {
            const time = Date.parse(item.time);
            if (since != null && time < since) {
                return false;
            }
            if (until != null && time > until) {
                return false;
            }
            if (options.source && item.source !== options.source) {
                return false;
            }
            if (options.level && item.level !== options.level) {
                return false;
            }
            return true;
        }).sort((left, right) => Date.parse(left.time) - Date.parse(right.time));
        if (matched.length > size) {
            return matched.slice(matched.length - size);
        }
        return matched;
    };

    return {
        limit: max,
        push,
        query,
        subscribe(listener) {
            if (typeof listener !== 'function') {
                return () => {};
            }
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        size() {
            return records.length;
        },
        clear() {
            records.length = 0;
        }
    };
};

const sharedCache = createLogCache();

module.exports = {
    DEFAULT_LIMIT,
    SOURCES,
    LEVELS,
    parseTime,
    createLogCache,
    sharedCache
};
