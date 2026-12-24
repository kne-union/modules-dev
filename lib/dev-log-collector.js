(function () {
    if (typeof window === 'undefined' || window.__MODULES_DEV_LOG_COLLECTOR__) {
        return;
    }
    window.__MODULES_DEV_LOG_COLLECTOR__ = true;

    var queue = [];
    var timer = null;
    var posting = false;
    var REPORT_URL = '/modules-dev-logs';
    var nativeFetch = typeof fetch === 'function' ? fetch : null;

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
            if (!nativeFetch) {
                done();
                return;
            }
            var payload = JSON.stringify({logs: batch});
            nativeFetch(REPORT_URL, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: payload,
                keepalive: payload.length < 60000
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

    var createId = function () {
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    };

    var storedId = function (storageName, key) {
        try {
            var storage = window[storageName];
            var id = storage.getItem(key);
            if (!id) {
                id = createId();
                storage.setItem(key, id);
            }
            return id;
        } catch (error) {
            // Storage can be blocked; the id then lasts until the page reloads.
            return createId();
        }
    };

    // localStorage is shared by all tabs of a browser, sessionStorage belongs to one tab.
    var clientId = storedId('localStorage', 'modules-dev-client-id');
    var windowId = storedId('sessionStorage', 'modules-dev-window-id');

    var pushRecord = function (record) {
        record.clientId = clientId;
        record.windowId = windowId;
        queue.push(record);
        if (!timer) {
            timer = setTimeout(flush, 200);
        }
    };

    var enqueue = function (level, message) {
        pushRecord({
            time: new Date().toISOString(),
            source: 'frontend',
            level: level,
            message: withCallStack(level, message)
        });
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

    // The dev server owns the switches, so turning one on records every browser and window.
    var switches = window.__MODULES_DEV_LOG_SWITCHES__ || {};
    var skipPolls = 0;

    var loadSwitches = function () {
        if (!nativeFetch) {
            return;
        }
        if (skipPolls > 0) {
            skipPolls -= 1;
            return;
        }
        nativeFetch(REPORT_URL + '?switches=1').then(function (response) {
            return response.json();
        }).then(function (payload) {
            switches = payload.switches || {};
        }).catch(function () {
            // The dev server is probably restarting; retry less often.
            skipPolls = 4;
        });
    };

    if (typeof setInterval === 'function') {
        setInterval(loadSwitches, 2000);
        window.addEventListener('focus', loadSwitches);
    }

    var actionEnabled = function () {
        return !!switches.action;
    };

    var pagePath = function () {
        try {
            return String(window.location.pathname || '') + String(window.location.search || '') + String(window.location.hash || '');
        } catch (error) {
            return '';
        }
    };

    var isModulesDevPage = function () {
        try {
            return /(^|\/)modules-dev-[^/?#]+/.test(String(window.location.pathname || ''));
        } catch (error) {
            return false;
        }
    };

    var clip = function (text, size) {
        var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        return value.length > size ? value.slice(0, size) + '…' : value;
    };

    var describeNode = function (node) {
        if (!node || node.nodeType !== 1) {
            return 'unknown';
        }
        var tag = String(node.tagName || '').toLowerCase();
        var parts = [tag];
        if (node.id) {
            parts.push('#' + node.id);
        }
        var name = node.getAttribute && node.getAttribute('name');
        if (name) {
            parts.push('[name=' + name + ']');
        }
        var label = '';
        if (node.getAttribute) {
            label = node.getAttribute('aria-label') || node.getAttribute('placeholder') || '';
        }
        if (!label && (tag === 'button' || tag === 'a' || (node.getAttribute && node.getAttribute('role') === 'button'))) {
            label = node.innerText || node.textContent || '';
        }
        label = clip(label, 60);
        if (label) {
            parts.push('"' + label + '"');
        }
        return parts.join('');
    };

    var fieldValue = function (node, limit) {
        var type = String(node.type || '').toLowerCase();
        if (type === 'password') {
            return '***';
        }
        if (type === 'file') {
            var files = node.files;
            if (!files || !files.length) {
                return '';
            }
            return Array.prototype.map.call(files, function (file) {
                return file.name;
            }).join(', ');
        }
        if (type === 'checkbox' || type === 'radio') {
            return node.checked ? 'checked' : 'unchecked';
        }
        var value = node.value == null ? '' : String(node.value);
        return limit ? clip(value, limit) : value;
    };

    var attr = function (node, name) {
        return node && node.getAttribute ? node.getAttribute(name) : null;
    };

    var SELECTOR_ATTRS = ['data-testid', 'data-test', 'data-id', 'name', 'aria-label', 'placeholder'];

    // Ids generated by React useId or rc-* change between renders.
    var isGeneratedId = function (id) {
        return /^rc[-_]|^«|:|_r_/.test(id);
    };

    // Shortest CSS selector that matches only this node at the time of the action.
    var selectorOf = function (node) {
        if (typeof document === 'undefined' || !document.querySelectorAll) {
            return '';
        }
        var matchesOnly = function (selector) {
            try {
                var found = document.querySelectorAll(selector);
                return found.length === 1 && found[0] === node;
            } catch (error) {
                return false;
            }
        };
        var tail = '';
        for (var current = node; current && current.nodeType === 1; current = current.parentElement) {
            var tag = current.localName;
            var names = ['id'].concat(SELECTOR_ATTRS);
            for (var i = 0; i < names.length; i += 1) {
                var value = attr(current, names[i]);
                if (!value || value.length > 100 || (names[i] === 'id' && isGeneratedId(value))) {
                    continue;
                }
                var anchored = tag + '[' + names[i] + '=' + JSON.stringify(value) + ']' + tail;
                if (matchesOnly(anchored)) {
                    return anchored;
                }
            }
            var index = 1;
            var sameTag = 0;
            var siblings = current.parentElement ? current.parentElement.children : [];
            for (var j = 0; j < siblings.length; j += 1) {
                if (siblings[j].localName === tag) {
                    sameTag += 1;
                    if (siblings[j] === current) {
                        index = sameTag;
                    }
                }
            }
            var path = tag + (sameTag > 1 ? ':nth-of-type(' + index + ')' : '') + tail;
            if (matchesOnly(path)) {
                return path;
            }
            tail = ' > ' + path;
        }
        return '';
    };

    var isEmpty = function (value) {
        return value == null || value === '' || (typeof value === 'object' && !Object.keys(value).length);
    };

    var dropEmpty = function (value) {
        if (Array.isArray(value)) {
            return value.map(dropEmpty);
        }
        if (!value || typeof value !== 'object') {
            return value;
        }
        var result = {};
        Object.keys(value).forEach(function (key) {
            var item = dropEmpty(value[key]);
            if (!isEmpty(item)) {
                result[key] = item;
            }
        });
        return result;
    };

    var nodeDetail = function (node) {
        if (!node || node.nodeType !== 1) {
            return null;
        }
        var text = String(node.innerText || node.textContent || '');
        if (text.length > 2000) {
            text = text.slice(0, 2000);
        }
        return {
            selector: selectorOf(node),
            tag: String(node.tagName || '').toLowerCase(),
            id: node.id || '',
            name: attr(node, 'name') || node.name || '',
            type: node.type || attr(node, 'type') || '',
            role: attr(node, 'role') || '',
            className: typeof node.className === 'string' ? node.className : '',
            ariaLabel: attr(node, 'aria-label') || '',
            placeholder: attr(node, 'placeholder') || '',
            href: node.href || attr(node, 'href') || '',
            text: text,
            value: /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName || '') ? fieldValue(node) : ''
        };
    };

    var formDetail = function (form) {
        var fields = [];
        if (!form || !form.elements) {
            return fields;
        }
        Array.prototype.forEach.call(form.elements, function (element) {
            if (!element || !element.name) {
                return;
            }
            fields.push({
                name: element.name,
                type: element.type || '',
                value: fieldValue(element)
            });
        });
        return fields;
    };

    var pageDetail = function () {
        var href = '';
        var title = '';
        try {
            href = String(window.location.href || pagePath());
        } catch (error) {
            href = pagePath();
        }
        try {
            title = typeof document !== 'undefined' ? String(document.title || '') : '';
        } catch (error) {
            title = '';
        }
        return {page: pagePath(), href: href, title: title};
    };

    var enqueueAction = function (message, detail) {
        if (!actionEnabled() || isModulesDevPage()) {
            return;
        }
        var record = {
            time: new Date().toISOString(),
            source: 'action',
            level: 'log',
            message: message
        };
        if (detail) {
            record.detail = dropEmpty(detail);
        }
        pushRecord(record);
    };

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('click', function (event) {
            try {
                var target = event.target;
                if (target && target.closest) {
                    target = target.closest('button, a, input, textarea, select, [role="button"], [role="menuitem"], [role="tab"], [role="switch"]') || target;
                }
                var clickDetail = pageDetail();
                clickDetail.type = 'click';
                clickDetail.target = nodeDetail(target);
                clickDetail.origin = nodeDetail(event.target);
                enqueueAction('click ' + describeNode(target) + ' @ ' + pagePath(), clickDetail);
            } catch (error) {
                // Collection must not break the page.
            }
        }, true);

        document.addEventListener('change', function (event) {
            try {
                var target = event.target;
                if (!target || !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) {
                    return;
                }
                var changeDetail = pageDetail();
                changeDetail.type = 'change';
                changeDetail.target = nodeDetail(target);
                changeDetail.value = fieldValue(target);
                enqueueAction('change ' + describeNode(target) + ' = ' + JSON.stringify(fieldValue(target, 120)) + ' @ ' + pagePath(), changeDetail);
            } catch (error) {
                // Collection must not break the page.
            }
        }, true);

        document.addEventListener('submit', function (event) {
            try {
                var submitDetail = pageDetail();
                submitDetail.type = 'submit';
                submitDetail.target = nodeDetail(event.target);
                submitDetail.fields = formDetail(event.target);
                enqueueAction('submit ' + describeNode(event.target) + ' @ ' + pagePath(), submitDetail);
            } catch (error) {
                // Collection must not break the page.
            }
        }, true);
    }

    var reportNavigate = function () {
        var navigateDetail = pageDetail();
        navigateDetail.type = 'navigate';
        enqueueAction('navigate ' + pagePath(), navigateDetail);
    };

    window.addEventListener('popstate', reportNavigate);
    window.addEventListener('hashchange', reportNavigate);

    if (window.history && typeof window.history.pushState === 'function') {
        ['pushState', 'replaceState'].forEach(function (method) {
            var original = window.history[method];
            if (typeof original !== 'function') {
                return;
            }
            window.history[method] = function () {
                var result = original.apply(this, arguments);
                try {
                    reportNavigate();
                } catch (error) {
                    // Collection must not break the page.
                }
                return result;
            };
        });
    }

    var requestEnabled = function () {
        return !!switches.request;
    };

    var skipRequestUrl = function (url) {
        var text = String(url || '');
        return text.indexOf('/modules-dev-logs') !== -1
            || text.indexOf('/modules-dev-mcp') !== -1
            || text.indexOf('/modules-dev-log-collector') !== -1
            || text.indexOf('/sockjs-node') !== -1
            || text.indexOf('hot-update') !== -1
            || text.indexOf('webpack-dev-server') !== -1;
    };

    var BODY_LIMIT = 256 * 1024;

    var clipBody = function (text) {
        var value = text == null ? '' : String(text);
        if (value.length <= BODY_LIMIT) {
            return {body: value, truncated: false};
        }
        return {body: value.slice(0, BODY_LIMIT), truncated: true};
    };

    var headerMap = function (headers) {
        var map = {};
        if (!headers) {
            return map;
        }
        try {
            if (typeof headers.forEach === 'function') {
                headers.forEach(function (value, key) {
                    map[key] = value;
                });
                return map;
            }
            if (Array.isArray(headers)) {
                headers.forEach(function (pair) {
                    if (pair && pair.length) {
                        map[pair[0]] = pair[1];
                    }
                });
                return map;
            }
            Object.keys(headers).forEach(function (key) {
                map[key] = headers[key];
            });
        } catch (error) {
            return map;
        }
        return map;
    };

    var readBodyText = function (body) {
        if (body == null) {
            return '';
        }
        if (typeof body === 'string') {
            return body;
        }
        if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
            return body.toString();
        }
        if (typeof FormData !== 'undefined' && body instanceof FormData) {
            var entries = [];
            body.forEach(function (value, key) {
                if (value && typeof value === 'object' && value.name) {
                    entries.push(key + '=<file ' + value.name + '>');
                } else {
                    entries.push(key + '=' + String(value));
                }
            });
            return entries.join('&');
        }
        if (typeof body === 'object' && typeof body.byteLength === 'number') {
            return '<binary ' + body.byteLength + ' bytes>';
        }
        try {
            return JSON.stringify(body);
        } catch (error) {
            return String(body);
        }
    };

    var parseResponseHeaders = function (text) {
        var map = {};
        String(text || '').split(/\r?\n/).forEach(function (line) {
            var index = line.indexOf(':');
            if (index > 0) {
                map[line.slice(0, index).trim()] = line.slice(index + 1).trim();
            }
        });
        return map;
    };

    var enqueueRequest = function (method, url, status, duration, errorMessage, detail) {
        if (!requestEnabled() || skipRequestUrl(url)) {
            return;
        }
        var code = Number(status) || 0;
        var level = code === 0 || code >= 500 ? 'error' : code >= 400 ? 'warn' : 'log';
        var message = String(method || 'GET').toUpperCase() + ' ' + clip(url, 300) + ' ' + (code || 'ERR') + ' ' + duration + 'ms';
        if (errorMessage) {
            message += ' ' + clip(errorMessage, 120);
        }
        message += ' @ ' + pagePath();
        var record = {
            time: new Date().toISOString(),
            source: 'request',
            level: level,
            message: message
        };
        if (detail) {
            record.detail = detail;
        }
        pushRecord(record);
    };

    var readFetchTarget = function (input, init) {
        var method = 'GET';
        var url = '';
        var headers = {};
        var body = '';
        if (typeof input === 'string') {
            url = input;
        } else if (input && typeof input === 'object') {
            url = input.url || String(input);
            if (input.method) {
                method = input.method;
            }
            headers = headerMap(input.headers);
        }
        if (init && init.method) {
            method = init.method;
        }
        if (init && init.headers) {
            headers = Object.assign(headers, headerMap(init.headers));
        }
        if (init && Object.prototype.hasOwnProperty.call(init, 'body')) {
            body = readBodyText(init.body);
        }
        return {method: method, url: url, headers: headers, body: body, input: input};
    };

    var finishFetch = function (target, response, started, errorMessage) {
        var duration = Date.now() - started;
        var requestBody = clipBody(target.body);
        var detail = {
            page: pagePath(),
            durationMs: duration,
            request: {
                method: String(target.method || 'GET').toUpperCase(),
                url: target.url,
                headers: target.headers || {},
                body: requestBody.body,
                truncated: requestBody.truncated
            },
            response: {
                status: response && response.status ? response.status : 0,
                headers: response ? headerMap(response.headers) : {},
                body: '',
                truncated: false
            }
        };
        if (errorMessage) {
            detail.error = String(errorMessage);
        }
        var done = function (text) {
            var responseBody = clipBody(text);
            detail.response.body = responseBody.body;
            detail.response.truncated = responseBody.truncated;
            enqueueRequest(target.method, target.url, detail.response.status, duration, errorMessage, detail);
        };
        if (!response || typeof response.clone !== 'function' || typeof response.clone().text !== 'function') {
            done('');
            return;
        }
        try {
            response.clone().text().then(done, function () {
                done('');
            });
        } catch (error) {
            done('');
        }
    };

    if (nativeFetch) {
        var wrappedFetch = function (input, init) {
            var self = this;
            var args = arguments;
            var target = readFetchTarget(input, init);
            var started = Date.now();
            var proceed = function () {
                return nativeFetch.apply(self, args).then(function (response) {
                    try {
                        if (requestEnabled() && !skipRequestUrl(target.url)) {
                            finishFetch(target, response, started);
                        }
                    } catch (error) {
                        // Collection must not break the request.
                    }
                    return response;
                }, function (error) {
                    try {
                        if (requestEnabled() && !skipRequestUrl(target.url)) {
                            finishFetch(target, null, started, error && error.message);
                        }
                    } catch (collectError) {
                        // Collection must not break the request.
                    }
                    throw error;
                });
            };
            var request = target.input;
            if (requestEnabled() && !target.body && request && typeof request.clone === 'function') {
                try {
                    return request.clone().text().then(function (text) {
                        target.body = text;
                        return proceed();
                    }, function () {
                        return proceed();
                    });
                } catch (error) {
                    return proceed();
                }
            }
            return proceed();
        };
        window.fetch = wrappedFetch;
        fetch = wrappedFetch;
    }

    if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
        var xhrOpen = window.XMLHttpRequest.prototype.open;
        var xhrSend = window.XMLHttpRequest.prototype.send;
        var xhrSetHeader = window.XMLHttpRequest.prototype.setRequestHeader;
        window.XMLHttpRequest.prototype.open = function (method, url) {
            this.__modulesDevMethod = method;
            this.__modulesDevUrl = url;
            this.__modulesDevHeaders = {};
            return xhrOpen.apply(this, arguments);
        };
        if (typeof xhrSetHeader === 'function') {
            window.XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
                try {
                    this.__modulesDevHeaders = this.__modulesDevHeaders || {};
                    this.__modulesDevHeaders[name] = value;
                } catch (error) {
                    // Collection must not break the request.
                }
                return xhrSetHeader.apply(this, arguments);
            };
        }
        window.XMLHttpRequest.prototype.send = function (body) {
            var xhr = this;
            var started = Date.now();
            var recorded = false;
            var record = function () {
                if (recorded) {
                    return;
                }
                recorded = true;
                try {
                    var requestBody = clipBody(readBodyText(body));
                    var responseText = '';
                    try {
                        if (!xhr.responseType || xhr.responseType === 'text') {
                            responseText = xhr.responseText || '';
                        } else {
                            responseText = '<responseType ' + xhr.responseType + '>';
                        }
                    } catch (error) {
                        responseText = '';
                    }
                    var responseBody = clipBody(responseText);
                    var headers = {};
                    try {
                        headers = parseResponseHeaders(xhr.getAllResponseHeaders && xhr.getAllResponseHeaders());
                    } catch (error) {
                        headers = {};
                    }
                    enqueueRequest(xhr.__modulesDevMethod, xhr.__modulesDevUrl, xhr.status, Date.now() - started, '', {
                        page: pagePath(),
                        durationMs: Date.now() - started,
                        request: {
                            method: String(xhr.__modulesDevMethod || 'GET').toUpperCase(),
                            url: xhr.__modulesDevUrl,
                            headers: xhr.__modulesDevHeaders || {},
                            body: requestBody.body,
                            truncated: requestBody.truncated
                        },
                        response: {
                            status: xhr.status || 0,
                            headers: headers,
                            body: responseBody.body,
                            truncated: responseBody.truncated
                        }
                    });
                } catch (error) {
                    // Collection must not break the request.
                }
            };
            if (typeof xhr.addEventListener === 'function') {
                xhr.addEventListener('loadend', record);
            }
            return xhrSend.apply(this, arguments);
        };
    }
})();
