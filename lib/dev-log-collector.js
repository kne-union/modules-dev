(function () {
    if (typeof window === 'undefined' || window.__MODULES_DEV_LOG_COLLECTOR__) {
        return;
    }
    window.__MODULES_DEV_LOG_COLLECTOR__ = true;

    var queue = [];
    var timer = null;
    var posting = false;
    var REPORT_URL = '/modules-dev-logs';

    var stackOf = function (item) {
        if (!item || (typeof item !== 'object' && typeof item !== 'function')) {
            return '';
        }
        if (typeof item.stack === 'string' && item.stack) {
            return item.stack;
        }
        return '';
    };

    var formatArg = function (item) {
        if (typeof item === 'string') {
            return item;
        }
        var stack = stackOf(item);
        if (stack) {
            return stack;
        }
        if (item && typeof item === 'object') {
            var nested = stackOf(item.error) || stackOf(item.reason);
            if (nested) {
                return nested;
            }
        }
        if (item instanceof Error) {
            return item.stack || item.message || String(item);
        }
        try {
            return JSON.stringify(item);
        } catch (error) {
            return String(item);
        }
    };

    var serialize = function (args) {
        var list = Array.prototype.slice.call(args);
        if (!list.length) {
            return '';
        }
        if (typeof list[0] !== 'string' || list.length === 1 || !/%[sdifoOc%]/.test(list[0])) {
            return list.map(formatArg).join(' ');
        }
        var index = 1;
        var text = list[0].replace(/%([sdifoOc%])/g, function (match, token) {
            if (token === '%') {
                return '%';
            }
            if (token === 'c') {
                index += 1;
                return '';
            }
            if (index >= list.length) {
                return match;
            }
            var value = list[index];
            index += 1;
            if (token === 'd' || token === 'i') {
                return String(parseInt(value, 10));
            }
            if (token === 'f') {
                return String(parseFloat(value));
            }
            return formatArg(value);
        });
        while (index < list.length) {
            text += ' ' + formatArg(list[index]);
            index += 1;
        }
        return text;
    };

    var flush = function () {
        timer = null;
        if (!queue.length || posting) {
            return;
        }
        var batch = queue.splice(0, queue.length);
        posting = true;
        var done = function () {
            posting = false;
            if (queue.length) {
                flush();
            }
        };
        try {
            fetch(REPORT_URL, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({logs: batch}),
                keepalive: true
            }).then(done, done);
        } catch (error) {
            done();
        }
    };

    var callerStack = function () {
        var stack = '';
        try {
            stack = new Error().stack || '';
        } catch (error) {
            return '';
        }
        return stack.split('\n').slice(1).filter(function (line) {
            return line.indexOf('modules-dev-log-collector') === -1;
        }).join('\n');
    };

    var withCallStack = function (level, message) {
        var text = String(message == null ? '' : message);
        if (level !== 'error' && level !== 'warn') {
            return text;
        }
        if (/\n\s*at\s+/.test(text) || /@\S+:\d+/.test(text)) {
            return text;
        }
        var frames = callerStack();
        return frames ? text + '\n' + frames : text;
    };

    var enqueue = function (level, message) {
        queue.push({
            time: new Date().toISOString(),
            source: 'frontend',
            level: level,
            message: withCallStack(level, message)
        });
        if (!timer) {
            timer = setTimeout(flush, 200);
        }
    };

    ['log', 'info', 'debug', 'warn', 'error'].forEach(function (method) {
        var original = console[method];
        if (typeof original !== 'function') {
            return;
        }
        console[method] = function () {
            original.apply(console, arguments);
            try {
                var level = method === 'warn' ? 'warn' : method === 'error' ? 'error' : 'log';
                enqueue(level, serialize(arguments));
            } catch (error) {
                // Collection must not break the browser console.
            }
        };
    });

    window.addEventListener('error', function (event) {
        try {
            var stack = stackOf(event && event.error);
            var message = stack || (event && event.message ? event.message : 'Script error');
            if (!stack && event && event.filename) {
                message += ' @ ' + event.filename + ':' + event.lineno;
                if (event.colno) {
                    message += ':' + event.colno;
                }
            }
            enqueue('error', message);
        } catch (error) {
            // Collection must not break the browser console.
        }
    });

    window.addEventListener('unhandledrejection', function (event) {
        try {
            var reason = event && event.reason;
            enqueue('error', formatArg(reason));
        } catch (error) {
            // Collection must not break the browser console.
        }
    });
})();
