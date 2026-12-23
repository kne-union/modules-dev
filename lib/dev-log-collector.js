(function () {
    if (typeof window === 'undefined' || window.__MODULES_DEV_LOG_COLLECTOR__) {
        return;
    }
    window.__MODULES_DEV_LOG_COLLECTOR__ = true;

    var queue = [];
    var timer = null;
    var posting = false;
    var REPORT_URL = '/modules-dev-logs';

    var serialize = function (args) {
        return Array.prototype.map.call(args, function (item) {
            if (typeof item === 'string') {
                return item;
            }
            if (item instanceof Error) {
                return item.stack || item.message || String(item);
            }
            try {
                return JSON.stringify(item);
            } catch (error) {
                return String(item);
            }
        }).join(' ');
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

    var enqueue = function (level, message) {
        queue.push({
            time: new Date().toISOString(),
            source: 'frontend',
            level: level,
            message: String(message)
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
            var message = event && event.message ? event.message : 'Script error';
            if (event && event.filename) {
                message += ' @ ' + event.filename + ':' + event.lineno;
            }
            enqueue('error', message);
        } catch (error) {
            // Collection must not break the browser console.
        }
    });

    window.addEventListener('unhandledrejection', function (event) {
        try {
            var reason = event && event.reason;
            var message = reason && reason.stack ? reason.stack : String(reason);
            enqueue('error', message);
        } catch (error) {
            // Collection must not break the browser console.
        }
    });
})();
