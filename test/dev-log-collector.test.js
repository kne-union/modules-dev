const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {expect} = require('chai');

const createStorage = () => {
    const store = {};
    return {
        getItem: key => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
        setItem: (key, value) => {
            store[key] = String(value);
        }
    };
};

describe('browser log collector', () => {
    it('挂钩 console 后仍调用原方法，并把日志放进上报队列', () => {
        const source = fs.readFileSync(path.join(__dirname, '../lib/dev-log-collector.js'), 'utf8');
        const printed = [];
        const posted = [];
        const listeners = {};
        const timers = [];
        const sandbox = {
            window: {},
            console: {
                log: (...args) => printed.push(['log', args]),
                info: (...args) => printed.push(['info', args]),
                debug: (...args) => printed.push(['debug', args]),
                warn: (...args) => printed.push(['warn', args]),
                error: (...args) => printed.push(['error', args])
            },
            setTimeout: fn => {
                timers.push(fn);
                return timers.length;
            },
            fetch: (url, options) => {
                posted.push({url, body: JSON.parse(options.body)});
                return Promise.resolve();
            },
            Error,
            JSON,
            Date,
            String,
            Array,
            parseInt,
            parseFloat
        };
        const flushTimers = () => {
            const pending = timers.splice(0, timers.length);
            pending.forEach(fn => fn());
            return Promise.resolve();
        };
        sandbox.window.addEventListener = (name, handler) => {
            listeners[name] = handler;
        };
        sandbox.window.console = sandbox.console;
        vm.runInNewContext(source, sandbox);
        sandbox.console.error('boom', {code: 1});
        expect(printed).to.deep.equal([['error', ['boom', {code: 1}]]]);
        return flushTimers().then(() => {
            expect(posted).to.have.length(1);
            expect(posted[0].url).to.equal('/modules-dev-logs');
            expect(posted[0].body.logs[0].level).to.equal('error');
            expect(posted[0].body.logs[0].message).to.contain('boom');
            const error = new Error('uncaught');
            listeners.error({message: 'uncaught', filename: 'app.js', lineno: 3, error});
            return flushTimers();
        }).then(() => {
            expect(posted[1].body.logs[0].message).to.contain('Error: uncaught');
            expect(posted[1].body.logs[0].message).to.match(/\n\s+at /);
            const thrown = new Error('console stack');
            sandbox.console.error(thrown);
            sandbox.console.error('React does not recognize the `%s` prop.', 'fetchOptions', 'fetchoptions');
            sandbox.console.error({isTrusted: true, message: 'Uncaught boom', filename: 'app.js', error: new Error('event stack')});
            return flushTimers();
        }).then(() => {
            const messages = posted[2].body.logs.map(item => item.message);
            expect(messages[0]).to.contain('Error: console stack');
            expect(messages[0]).to.match(/\n\s+at /);
            expect(messages[1]).to.contain('React does not recognize the `fetchOptions` prop. fetchoptions');
            expect(messages[1]).to.match(/\n\s+at /);
            expect(messages[2]).to.contain('Error: event stack');
            expect(messages[2]).to.match(/\n\s+at /);
            sandbox.console.error({isTrusted: true, type: 'click'});
            return flushTimers();
        }).then(() => {
            const message = posted[3].body.logs[0].message;
            expect(message).to.contain('"isTrusted":true');
            expect(message).to.contain('"type":"click"');
            expect(message).to.match(/\n\s+at /);
        });
    });

    it('开关打开后记录点击和密码框变更，关闭时不记录', () => {
        const source = fs.readFileSync(path.join(__dirname, '../lib/dev-log-collector.js'), 'utf8');
        const posted = [];
        const timers = [];
        const docListeners = {};
        const switches = {};
        const button = {
            nodeType: 1,
            tagName: 'BUTTON',
            id: 'save',
            innerText: '保存',
            textContent: '保存',
            localName: 'button',
            getAttribute: name => name === 'id' ? 'save' : null,
            closest: () => button
        };
        const password = {
            nodeType: 1,
            tagName: 'INPUT',
            type: 'password',
            name: 'password',
            value: 'secret',
            getAttribute: name => name === 'name' ? 'password' : null
        };
        const sandbox = {
            window: {
                __MODULES_DEV_LOG_SWITCHES__: switches,
                localStorage: createStorage(),
                sessionStorage: createStorage(),
                location: {pathname: '/form', search: '', hash: ''},
                history: {
                    pushState() {},
                    replaceState() {}
                },
                addEventListener() {}
            },
            document: {
                addEventListener: (name, handler) => {
                    docListeners[name] = handler;
                },
                querySelectorAll: selector => selector === 'button[id="save"]' ? [button] : []
            },
            console: {
                log() {},
                info() {},
                debug() {},
                warn() {},
                error() {}
            },
            setTimeout: fn => {
                timers.push(fn);
                return timers.length;
            },
            fetch: (url, options) => {
                posted.push({url, body: JSON.parse(options.body)});
                return Promise.resolve();
            },
            Error,
            JSON,
            Date,
            String,
            Array,
            parseInt,
            parseFloat
        };
        sandbox.window.console = sandbox.console;
        vm.runInNewContext(source, sandbox);
        docListeners.click({target: button});
        timers.splice(0, timers.length).forEach(fn => fn());
        expect(posted).to.have.length(0);

        switches.action = true;
        docListeners.click({target: button});
        docListeners.change({target: password});
        timers.splice(0, timers.length).forEach(fn => fn());
        expect(posted).to.have.length(1);
        expect(posted[0].body.logs.map(item => item.source)).to.deep.equal(['action', 'action']);
        const ids = posted[0].body.logs.map(item => [item.clientId, item.windowId]);
        expect(ids[0]).to.deep.equal(ids[1]);
        expect(ids[0]).to.deep.equal([
            sandbox.window.localStorage.getItem('modules-dev-client-id'),
            sandbox.window.sessionStorage.getItem('modules-dev-window-id')
        ]);
        expect(posted[0].body.logs[0].message).to.equal('click button#save"保存" @ /form');
        expect(posted[0].body.logs[1].message).to.equal('change input[name=password] = "***" @ /form');
        expect(posted[0].body.logs[1].message).to.not.contain('secret');
        expect(posted[0].body.logs[0].detail.type).to.equal('click');
        expect(posted[0].body.logs[0].detail.target.id).to.equal('save');
        expect(posted[0].body.logs[0].detail.target).to.deep.equal({
            selector: 'button[id="save"]',
            tag: 'button',
            id: 'save',
            text: '保存'
        });
        expect(posted[0].body.logs[1].detail.type).to.equal('change');
        expect(posted[0].body.logs[1].detail.value).to.equal('***');
        expect(JSON.stringify(posted[0].body.logs[1].detail)).to.not.contain('secret');

        sandbox.window.location.pathname = '/modules-dev-terminal';
        docListeners.click({target: button});
        sandbox.window.history.pushState();
        timers.splice(0, timers.length).forEach(fn => fn());
        expect(posted).to.have.length(1);
    });

    it('请求日志开关打开后记录 fetch，关闭时和采集自身请求不记录', () => {
        const source = fs.readFileSync(path.join(__dirname, '../lib/dev-log-collector.js'), 'utf8');
        const posted = [];
        const timers = [];
        const switches = {};
        const sandbox = {
            window: {
                __MODULES_DEV_LOG_SWITCHES__: switches,
                localStorage: createStorage(),
                sessionStorage: createStorage(),
                location: {pathname: '/jobs', search: '', hash: ''},
                history: {
                    pushState() {},
                    replaceState() {}
                },
                addEventListener() {}
            },
            console: {
                log() {},
                info() {},
                debug() {},
                warn() {},
                error() {}
            },
            setTimeout: fn => {
                timers.push(fn);
                return timers.length;
            },
            fetch: (url, options) => {
                if (url === '/modules-dev-logs' && options && options.body) {
                    posted.push({url, body: JSON.parse(options.body)});
                    return Promise.resolve({status: 200});
                }
                const status = url === '/api/missing' ? 404 : 200;
                const text = url === '/api/jobs' ? '{"items":[]}' : '{"error":"missing"}';
                return Promise.resolve({
                    status,
                    headers: {
                        forEach: handler => handler('application/json', 'content-type')
                    },
                    clone() {
                        return this;
                    },
                    text: () => Promise.resolve(text)
                });
            },
            Promise,
            Error,
            JSON,
            Date,
            String,
            Array,
            Object,
            parseInt,
            parseFloat
        };
        sandbox.window.console = sandbox.console;
        sandbox.window.fetch = sandbox.fetch;
        vm.runInNewContext(source, sandbox);
        const flush = () => {
            timers.splice(0, timers.length).forEach(fn => fn());
            return Promise.resolve();
        };
        const settle = () => Promise.resolve().then(() => Promise.resolve());
        return sandbox.fetch('/api/jobs').then(settle).then(flush).then(() => {
            expect(posted).to.have.length(0);
            switches.request = true;
            return sandbox.fetch('/api/jobs', {
                method: 'POST',
                headers: {'x-token': 'abc'},
                body: '{"name":"neo"}'
            });
        }).then(settle).then(flush).then(() => {
            expect(posted).to.have.length(1);
            expect(posted[0].body.logs).to.have.length(1);
            expect(posted[0].body.logs[0].source).to.equal('request');
            expect(posted[0].body.logs[0].level).to.equal('log');
            expect(posted[0].body.logs[0].message).to.match(/^POST \/api\/jobs 200 \d+ms @ \/jobs$/);
            expect(posted[0].body.logs[0].detail.request.headers['x-token']).to.equal('abc');
            expect(posted[0].body.logs[0].detail.request.body).to.equal('{"name":"neo"}');
            expect(posted[0].body.logs[0].detail.response.body).to.equal('{"items":[]}');
            return sandbox.fetch('/api/missing');
        }).then(settle).then(flush).then(() => {
            expect(posted[1].body.logs[0].level).to.equal('warn');
            expect(posted[1].body.logs[0].message).to.contain('GET /api/missing 404');
            return sandbox.fetch('/modules-dev-logs');
        }).then(settle).then(flush).then(() => {
            expect(posted).to.have.length(2);
        });
    });
});
