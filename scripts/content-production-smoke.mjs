import fs from 'node:fs';
import crypto from 'node:crypto';
import { render, validate, forFile } from './content-gate.mjs';

const base = new URL(
    process.argv[2] || 'https://dorsalaq.dev'
);

if (
    base.origin !== 'https://dorsalaq.dev' ||
    base.username ||
    base.password
) {
    throw new Error('Unexpected production origin');
}

const manifest = validate(JSON.parse(
    fs.readFileSync('content/site.json', 'utf8')
));

const report = {
    timestamp: new Date().toISOString(),
    origin: base.origin,
    status: 'FAIL',
    checks: []
};

function requireCheck(condition, message) {
    if (!condition) throw new Error(message);
}

function record(name, condition, message) {
    report.checks.push({
        name,
        status: condition ? 'PASS' : 'FAIL'
    });
    requireCheck(condition, message);
}

async function getPage(route) {
    const response = await fetch(
        new URL(route, base),
        {
            redirect: 'error',
            signal: AbortSignal.timeout(15000),
            cache: 'no-store'
        }
    );

    requireCheck(
        response.status === 200,
        `${route}: HTTP ${response.status}`
    );

    requireCheck(
        /text\/html/i.test(
            response.headers.get('content-type') || ''
        ),
        `${route}: unexpected content type`
    );

    return {
        response,
        body: await response.text()
    };
}

function digest(body) {
    return crypto.createHash('sha256')
        .update(body)
        .digest('hex');
}

try {
    const home = await getPage('/');

    record(
        'managed_content',
        render(home.body, forFile(manifest, "index.html")) === home.body,
        'Managed content differs from approved manifest'
    );

    const links = [...home.body.matchAll(
        /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi
    )];

    const assistantLinks = links.filter(match =>
        /^Ask\s+Dorsal\s+AQ$/i.test(
            match[2].replace(/<[^>]*>/g, '').trim()
        )
    );

    record(
        'assistant_link_count',
        assistantLinks.length === 2,
        'Expected exactly two Ask Dorsal AQ links'
    );

    const approvedRoutes = new Set([
        '/assistant',
        '/assistant.html',
        '/assistant/'
    ]);

    const destinations = assistantLinks.map(match => {
        const href = match[1].match(
            /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
        );

        requireCheck(href, 'Assistant link has no href');

        const url = new URL(
            href[1] ?? href[2] ?? href[3],
            base
        );

        requireCheck(
            url.origin === base.origin &&
            !url.username &&
            !url.password &&
            approvedRoutes.has(url.pathname) &&
            !url.search &&
            !url.hash,
            'Unapproved assistant destination'
        );

        return url.pathname;
    });

    record(
        'assistant_destinations',
        true,
        ''
    );

    report.checks.push({
        route: '/',
        status: 'PASS',
        sha256: digest(home.body)
    });

    const routes = new Set([
        ...destinations,
        '/assistant.html'
    ]);

    for (const route of routes) {
        const page = await getPage(route);

        record(
            `${route}:page_identity`,
            /<title\b[^>]*>\s*Dorsal AQ \| AI Technology Assistant\s*<\/title>/i
                .test(page.body),
            `${route}: incorrect page identity`
        );

        record(`${route}:managed_content`, render(page.body, forFile(manifest,'assistant.html')) === page.body, 'Managed content differs');
        record(
            `${route}:csp`,
            /(?:^|;)\s*default-src\s+'none'\s*(?:;|$)/i
                .test(page.response.headers.get(
                    'content-security-policy'
                ) || ''),
            `${route}: missing required CSP directive`
        );

        record(
            `${route}:nosniff`,
            page.response.headers.get(
                'x-content-type-options'
            ) === 'nosniff',
            `${route}: missing nosniff header`
        );

        record(
            `${route}:frame_protection`,
            page.response.headers.get(
                'x-frame-options'
            ) === 'DENY',
            `${route}: missing frame protection`
        );

        report.checks.push({
            route,
            status: 'PASS',
            sha256: digest(page.body)
        });
    }

    const lab=await getPage('/ai-lab.html');
    record('ai-lab:managed_content',render(lab.body,forFile(manifest,'ai-lab.html'))===lab.body,'Managed content differs');
    report.status = 'PASS';

} catch (error) {
    report.error = String(error.message).slice(0, 300);
    process.exitCode = 1;
} finally {
    console.log(JSON.stringify(report, null, 2));
}