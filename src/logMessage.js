const ACTION_LABELS = {
    click: '点击',
    change: '输入',
    submit: '提交',
    navigate: '跳转'
};

export const parseRequestMessage = message => {
    const text = String(message || '');
    const matched = text.match(/^(\S+) (.+?) (\d{3}|ERR) (\d+)ms(?: (.*?))? @ (.*)$/);
    if (!matched) {
        return {method: '', url: text, status: '', duration: '', error: '', page: ''};
    }
    return {
        method: matched[1],
        url: matched[2],
        status: matched[3],
        duration: `${matched[4]}ms`,
        error: matched[5] || '',
        page: matched[6]
    };
};

export const parseActionMessage = message => {
    const text = String(message || '');
    const matched = text.match(/^(click|change|submit|navigate) (.*)$/);
    if (!matched) {
        return {type: '', label: '', target: text, page: ''};
    }
    const [, type, rest] = matched;
    const index = type === 'navigate' ? -1 : rest.lastIndexOf(' @ ');
    return {
        type,
        label: ACTION_LABELS[type],
        target: index < 0 ? rest : rest.slice(0, index),
        page: index < 0 ? '' : rest.slice(index + 3)
    };
};

const CHECK_VALUES = {checked: '已勾选', unchecked: '未勾选'};

// Turns an action detail file into a readable name and the facts worth showing first.
export const describeAction = detail => {
    const {type, target = {}, value, fields = [], page = '', title = ''} = detail || {};
    const isCheck = target.type === 'checkbox' || target.type === 'radio';
    const text = /^(input|textarea|select|form)$/.test(target.tag) ? '' : target.text;
    const name = String(target.ariaLabel || target.placeholder || text || target.name || target.id || '').replace(/\s+/g, ' ').trim();
    const facts = [];
    if (type === 'change') {
        facts.push({label: '值', text: (isCheck && CHECK_VALUES[value]) || value || '（空）'});
    }
    if (type === 'submit' && fields.length) {
        facts.push({label: '字段', text: fields.map(item => item.name).join('、')});
    }
    if (target.selector) {
        facts.push({label: '元素', text: target.selector, code: true});
    }
    if (page) {
        facts.push({label: '页面', text: page, note: title});
    }
    return {
        name: type === 'navigate' ? title || page : name.length > 80 ? `${name.slice(0, 80)}…` : name || `<${target.tag || 'unknown'}>`,
        facts
    };
};

export const formatBody = text => {
    const value = text == null ? '' : String(text);
    try {
        return JSON.stringify(JSON.parse(value), null, 2);
    } catch (error) {
        return value;
    }
};

export const formatClock = time => {
    const date = new Date(time);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map(item => String(item).padStart(2, '0')).join(':');
};
