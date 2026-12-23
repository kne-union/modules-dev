const {expect} = require('chai');
const {createLogCache, parseTime} = require('../lib/dev-log-cache');

describe('dev log cache', () => {
    it('超过上限时丢掉最旧记录', () => {
        const cache = createLogCache(3);
        cache.push({time: '2026-12-23T08:00:00.000Z', source: 'frontend', level: 'log', message: 'a'});
        cache.push({time: '2026-12-23T08:00:01.000Z', source: 'frontend', level: 'log', message: 'b'});
        cache.push({time: '2026-12-23T08:00:02.000Z', source: 'frontend', level: 'log', message: 'c'});
        cache.push({time: '2026-12-23T08:00:03.000Z', source: 'frontend', level: 'log', message: 'd'});
        expect(cache.size()).to.equal(3);
        expect(cache.query().map(item => item.message)).to.deep.equal(['b', 'c', 'd']);
    });

    it('按 since / until 闭区间查询，并支持只传一侧', () => {
        const cache = createLogCache(10);
        cache.push({time: '2026-12-23T08:00:00.000Z', source: 'frontend', level: 'log', message: 'a'});
        cache.push({time: '2026-12-23T08:00:01.000Z', source: 'backend', level: 'warn', message: 'b'});
        cache.push({time: '2026-12-23T08:00:02.000Z', source: 'compiler', level: 'error', message: 'c'});
        expect(cache.query({
            since: '2026-12-23T08:00:01.000Z',
            until: '2026-12-23T08:00:02.000Z'
        }).map(item => item.message)).to.deep.equal(['b', 'c']);
        expect(cache.query({since: Date.parse('2026-12-23T08:00:02.000Z')}).map(item => item.message)).to.deep.equal(['c']);
        expect(cache.query({until: '2026-12-23T08:00:00.000Z'}).map(item => item.message)).to.deep.equal(['a']);
        expect(cache.query({source: 'backend', level: 'warn'}).map(item => item.message)).to.deep.equal(['b']);
    });

    it('非法时间参数直接报错', () => {
        expect(() => parseTime('not-a-time', 'since')).to.throw(/Invalid since/);
        const cache = createLogCache(2);
        expect(() => cache.query({since: 'yesterday'})).to.throw(/Invalid since/);
    });
});
