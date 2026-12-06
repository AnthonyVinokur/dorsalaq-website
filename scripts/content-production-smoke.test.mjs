import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const home = fs.readFileSync('index.html', 'utf8');
const lab = fs.readFileSync('ai-lab.html','utf8');
const assistant = fs.readFileSync('assistant.html', 'utf8');

const headers = {
    'content-type': 'text/html',
    'content-security-policy': "default-src 'none'",
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY'
};

function evaluate(html = home, page = assistant, security = headers) {
    const bootstrap = `
        globalThis.fetch = async url => {
            const route = new URL(url).pathname;
            return new Response(
                route === '/ai-lab.html' ? ${JSON.stringify(lab)} : route === '/' ? ${JSON.stringify(html)}
                              : ${JSON.stringify(page)},
                {
                    status: 200,
                    headers: ${JSON.stringify(security)}
                }
            );
        };
        await import('./scripts/content-production-smoke.mjs');
    `;

    const result = spawnSync(
        process.execPath,
        ['--input-type=module', '-'],
        { input: bootstrap, encoding: 'utf8', timeout: 20000 }
    );

    assert.ifError(result.error);
    const report = JSON.parse(result.stdout);

    assert.equal(
        result.status,
        report.status === 'PASS' ? 0 : 1
    );

    return report;
}

test('SMOKE-001: original assistant route accepted', () => {
    assert.equal(evaluate().status, 'PASS');
});

test('SMOKE-002: pretty URL accepted', () => {
    const html = home.replaceAll(
        'href="/assistant.html"',
        'href="/assistant"'
    );
    assert.notEqual(html, home);
    assert.equal(evaluate(html).status, 'PASS');
});

test('SMOKE-003: single-quoted attributes accepted', () => {
    const html = home.replaceAll(
        'href="/assistant.html"',
        "href='/assistant'"
    );
    assert.notEqual(html, home);
    assert.equal(evaluate(html).status, 'PASS');
});

test('SMOKE-004: missing assistant link rejected', () => {
    const html = home.replace(
        /<a\b[^>]*href="\/assistant\.html"[^>]*>[\s\S]*?<\/a>/i,
        ''
    );
    assert.notEqual(html, home);
    const result = evaluate(html);
    assert.equal(result.status, 'FAIL');
    assert.match(result.error, /exactly two|Missing or duplicate marker/);
});

test('SMOKE-005: external destination rejected', () => {
    const html = home.replace(
        'href="/assistant.html"',
        'href="https://example.com/assistant"'
    );
    assert.notEqual(html, home);
    const result = evaluate(html);
    assert.equal(result.status, 'FAIL');
    assert.match(result.error, /Unapproved assistant destination/);
});

test('SMOKE-006: incorrect assistant page rejected', () => {
    const result = evaluate(
        home,
        '<html><title>Wrong page</title></html>'
    );
    assert.equal(result.status, 'FAIL');
    assert.match(result.error, /incorrect page identity/);
});

test('SMOKE-007: missing security header rejected', () => {
    const security = { ...headers };
    delete security['x-content-type-options'];
    const result = evaluate(home, assistant, security);
    assert.equal(result.status, 'FAIL');
    assert.match(result.error, /missing nosniff/);
});

test('SMOKE-008: modified managed content rejected', () => {
    const html = home.replace(
        /<!-- content:product-video-description -->[\s\S]*?<!-- \/content:product-video-description -->/,
        '<!-- content:product-video-description -->Unauthorized change<!-- /content:product-video-description -->'
    );
    assert.notEqual(html, home);
    const result = evaluate(html);
    assert.equal(result.status, 'FAIL');
    assert.match(result.error, /Managed content differs/);
});