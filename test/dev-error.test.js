const {expect} = require('chai');

describe('dev error summary', () => {
    let compileErrorSummary;
    let runtimeErrorSummary;

    before(async () => {
        const module = await import('../src/devErrorSummary.js');
        compileErrorSummary = module.compileErrorSummary;
        runtimeErrorSummary = module.runtimeErrorSummary;
    });

    it('uses the latest compile error and skips the generic failure line', () => {
        const summary = compileErrorSummary([
            {source: 'compiler', level: 'error', time: '2026-12-24T06:00:00.000Z', message: 'old error'},
            {source: 'compiler', level: 'error', time: '2026-12-24T06:21:59.763Z', message: "src/ModelDetail.js\n252:10  'Modal' is not defined"},
            {source: 'compiler', level: 'error', time: '2026-12-24T06:21:59.763Z', message: 'Failed to compile'}
        ]);
        expect(summary).to.equal("编译失败：src/ModelDetail.js");
    });

    it('returns empty when the latest compile has no error', () => {
        expect(compileErrorSummary([
            {source: 'compiler', level: 'error', time: '2026-12-24T06:00:00.000Z', message: 'old error'},
            {source: 'compiler', level: 'log', time: '2026-12-24T06:22:10.000Z', message: 'Compiled successfully'}
        ])).to.equal('');
    });

    it('keeps the first line of a runtime error', () => {
        expect(runtimeErrorSummary(new Error('boom\n    at App'))).to.equal('页面报错：boom');
    });
});
