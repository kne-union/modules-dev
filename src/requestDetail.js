const BODY_LESS = ['GET', 'HEAD'];
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

export const splitRequestUrl = (url, origin) => {
    try {
        const parsed = new URL(url, origin);
        return {
            path: (parsed.origin === origin ? '' : parsed.origin) + parsed.pathname,
            query: Array.from(parsed.searchParams.entries()).map(([name, value]) => ({name, value}))
        };
    } catch (error) {
        return {path: String(url || ''), query: []};
    }
};

export const isSafeMethod = method => SAFE_METHODS.includes(String(method || 'GET').toUpperCase());

const headerValue = (headers, name) => {
    const key = Object.keys(headers || {}).find(item => item.toLowerCase() === name);
    return key ? String(headers[key]) : '';
};

// Returns why the recorded request cannot be sent again as it was, or '' when it can.
export const replayBlockedReason = request => {
    if (!request || !request.url) {
        return '没有记录到请求内容';
    }
    const body = String(request.body || '');
    if (!body || BODY_LESS.includes(String(request.method || 'GET').toUpperCase())) {
        return '';
    }
    if (request.truncated) {
        return '请求正文过长，只记录了一部分';
    }
    const contentType = headerValue(request.headers, 'content-type');
    if (!contentType || /multipart\/form-data/i.test(contentType) || /^<binary \d+ bytes>$/.test(body)) {
        return '表单上传或二进制正文没有完整记录';
    }
    return '';
};

export const buildReplay = (request, {origin, page, accessToken} = {}) => {
    const method = String(request.method || 'GET').toUpperCase();
    const url = new URL(request.url, new URL(page || '/', origin));
    const headers = Object.assign({}, request.headers);
    // The recorded token may have expired. Never send ours to another origin.
    if (accessToken && url.origin === origin) {
        Object.keys(headers).forEach(key => {
            if (key.toLowerCase() === 'authorization' && /^Bearer /i.test(headers[key])) {
                headers[key] = `Bearer ${accessToken}`;
            }
        });
    }
    const options = {method, headers, credentials: url.origin === origin ? 'include' : 'same-origin'};
    if (request.body && !BODY_LESS.includes(method)) {
        options.body = request.body;
    }
    return {url: url.href, options};
};

const trimSlash = path => path.replace(/\/+$/, '') || '/';

const basePaths = doc => {
    const urls = Array.isArray(doc.servers) ? doc.servers.map(item => item && item.url) : [doc.basePath];
    return urls.concat('/').map(url => {
        try {
            return trimSlash(new URL(url || '/', 'http://localhost').pathname);
        } catch (error) {
            return '/';
        }
    });
};

const matchTemplate = (template, path) => {
    const pattern = trimSlash(template).split(/(\{[^}]+\})/).map(part => {
        if (/^\{.*\}$/.test(part)) {
            return part === '{*}' ? '.*' : '[^/]+';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    return new RegExp(`^${pattern}$`).test(path);
};

// Narrows an OpenAPI document to the one operation that serves this request.
export const pickOperationDoc = (doc, {method, url, origin}) => {
    let parsed;
    try {
        parsed = new URL(url, origin);
    } catch (error) {
        return null;
    }
    if (!doc || !doc.paths || parsed.origin !== origin) {
        return null;
    }
    const verb = String(method || 'GET').toLowerCase();
    const pathname = trimSlash(parsed.pathname);
    const candidates = basePaths(doc)
        .filter(base => base === '/' || pathname === base || pathname.startsWith(`${base}/`))
        .map(base => base === '/' ? pathname : pathname.slice(base.length) || '/');
    // Literal paths win over templates such as /users/{id}.
    const matched = Object.keys(doc.paths)
        .filter(path => doc.paths[path] && doc.paths[path][verb] && candidates.some(item => matchTemplate(path, item)))
        .sort((a, b) => a.split('{').length - b.split('{').length)[0];
    if (!matched) {
        return null;
    }
    const item = Object.assign({}, doc.paths[matched]);
    HTTP_METHODS.filter(name => name !== verb).forEach(name => {
        delete item[name];
    });
    return Object.assign({}, doc, {paths: {[matched]: item}});
};
