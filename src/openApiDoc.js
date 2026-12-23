export const DEFAULT_OPEN_API_URL = '/open-api.json';

export const readOpenApiPayload = payload => {
    if (!payload || typeof payload !== 'object') {
        return null;
    }
    if (payload.openapi || payload.swagger) {
        return payload;
    }
    const nested = payload.data;
    if (nested && typeof nested === 'object' && (nested.openapi || nested.swagger)) {
        return nested;
    }
    return null;
};

export const resolveApiDocOption = apiDoc => {
    if (apiDoc === false) {
        return null;
    }
    if (typeof apiDoc === 'string' && apiDoc) {
        return {url: apiDoc};
    }
    if (apiDoc && typeof apiDoc === 'object') {
        return {url: apiDoc.url || DEFAULT_OPEN_API_URL};
    }
    return {url: DEFAULT_OPEN_API_URL};
};

export const hasCustomApiDocPath = (paths = []) => paths.some(item => {
    if (!item) {
        return false;
    }
    const path = String(item.path || '').replace(/\/+$/, '');
    return item.key === 'apis' || path === '/modules-dev-apis' || path === 'modules-dev-apis' || path.endsWith('/modules-dev-apis');
});

export const loadOpenApiDoc = async (preset, url = DEFAULT_OPEN_API_URL) => {
    try {
        let payload;
        if (preset && typeof preset.ajax === 'function') {
            const res = await preset.ajax({url});
            payload = res && Object.prototype.hasOwnProperty.call(res, 'data') ? res.data : res;
        } else {
            const res = await fetch(url, {credentials: 'include'});
            payload = res.ok ? await res.json().catch(() => null) : null;
        }
        const doc = readOpenApiPayload(payload);
        if (doc) {
            return {doc, available: true};
        }
        return {doc: null, available: false, error: new Error(`${url} 没有返回 OpenAPI 文档`)};
    } catch (error) {
        return {doc: null, available: false, error};
    }
};

export const readAccessToken = async preset => {
    const oidc = preset && preset.oidc;
    if (!oidc || typeof oidc.getAccessToken !== 'function') {
        return '';
    }
    try {
        return (await oidc.getAccessToken()) || '';
    } catch (error) {
        return '';
    }
};
