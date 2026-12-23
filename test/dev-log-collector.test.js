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
});
