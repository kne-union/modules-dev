const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {expect} = require('chai');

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
            Array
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
            listeners.error({message: 'uncaught', filename: 'app.js', lineno: 3});
            return flushTimers();
        }).then(() => {
            expect(posted[1].body.logs[0].message).to.equal('uncaught @ app.js:3');
        });
    });
});
