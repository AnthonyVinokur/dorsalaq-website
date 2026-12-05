import pytest
from playwright.sync_api import expect


@pytest.fixture
def homepage(page, site_url):
    page.set_viewport_size({
        "width": 1440,
        "height": 900,
    })

    def local_only(route):
        url = route.request.url

        if "/api/" in url:
            route.abort()
        elif url.startswith(site_url + "/"):
            route.continue_()
        else:
            route.abort()

    page.route("**/*", local_only)
    page.goto(site_url + "/")

    return page


def test_nav_001_desktop_ai_button(homepage):
    link = homepage.locator(
        ".nav-menu"
    ).get_by_role("link", name="Ask Dorsal AQ")

    expect(link).to_be_visible()
    expect(link).to_have_attribute(
        "href", "/assistant.html"
    )


def test_nav_002_hero_ai_button(homepage):
    link = homepage.locator(
        ".hero-actions"
    ).get_by_role("link", name="Ask Dorsal AQ")

    expect(link).to_be_visible()
    expect(link).to_have_attribute(
        "href", "/assistant.html"
    )


def test_nav_003_open_assistant(homepage, site_url):
    homepage.locator(
        ".nav-menu"
    ).get_by_role(
        "link", name="Ask Dorsal AQ"
    ).click()

    expect(homepage).to_have_url(
        site_url + "/assistant.html"
    )

    expect(
        homepage.get_by_role(
            "heading", name="Ask Dorsal AQ"
        )
    ).to_be_visible()


def test_nav_004_return_to_homepage(homepage, site_url):
    homepage.locator(
        ".hero-actions"
    ).get_by_role(
        "link", name="Ask Dorsal AQ"
    ).click()

    homepage.get_by_role(
        "link", name="Back to website"
    ).click()

    expect(homepage).to_have_url(
        site_url + "/"
    )

    expect(
        homepage.locator("#hero-title")
    ).to_be_visible()


def test_nav_005_mobile_hero_button(homepage):
    homepage.set_viewport_size({
        "width": 390,
        "height": 844,
    })

    expect(
        homepage.locator(
            ".hero-actions"
        ).get_by_role(
            "link", name="Ask Dorsal AQ"
        )
    ).to_be_visible()


def test_nav_006_mobile_menu(homepage, site_url):
    homepage.set_viewport_size({
        "width": 390,
        "height": 844,
    })

    toggle = homepage.locator(".nav-toggle")

    expect(toggle).to_be_visible()
    toggle.click()

    expect(toggle).to_have_attribute(
        "aria-expanded", "true"
    )

    link = homepage.locator(
        ".nav-menu"
    ).get_by_role("link", name="Ask Dorsal AQ")

    expect(link).to_be_visible()
    link.click()

    expect(homepage).to_have_url(
        site_url + "/assistant.html"
    )


@pytest.mark.parametrize(
    "width",
    [320, 390, 768, 1024, 1200, 1201, 1440, 1920]
)
def test_nav_007_responsive_layout(homepage, width):
    homepage.set_viewport_size({
        "width": width,
        "height": 900,
    })

    assert homepage.evaluate(
        "document.documentElement.scrollWidth "
        "<= window.innerWidth"
    ), f"Horizontal overflow at {width}px"


def test_nav_008_keyboard_navigation(homepage, site_url):
    link = homepage.locator(
        ".nav-menu"
    ).get_by_role("link", name="Ask Dorsal AQ")

    for _ in range(30):
        homepage.keyboard.press("Tab")

        if link.evaluate(
            "(element) => document.activeElement === element"
        ):
            break

    expect(link).to_be_focused()

    homepage.keyboard.press("Enter")

    expect(homepage).to_have_url(
        site_url + "/assistant.html"
    )


# Check actual geometry, not only document scroll width.
def header_errors(page):
    return page.evaluate("""() => {
        const nav = document.querySelector('.site-header .nav');
        const bounds = nav.getBoundingClientRect();
        const desktop = matchMedia('(min-width: 1201px)').matches;
        const selector = desktop
            ? '.site-header .logo, .nav-menu a'
            : '.site-header .logo, .nav-toggle';
        const elements = [...document.querySelectorAll(selector)];
        const errors = [];
        const rects = elements.map(el => {
            const r = el.getBoundingClientRect();
            const name = el.textContent.trim();
            if (!r.width || !r.height || r.left < bounds.left - 1 ||
                r.right > bounds.right + 1 || r.top < bounds.top - 1 ||
                r.bottom > bounds.bottom + 1)
                errors.push('outside header: ' + name);
            if (el.scrollHeight > el.clientHeight + 1 ||
                el.scrollWidth > el.clientWidth + 1)
                errors.push('internal overflow: ' + name);
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const lines = [];
            while (walker.nextNode()) {
                if (!walker.currentNode.textContent.trim() ||
                    walker.currentNode.parentElement.closest('.sr-only')) continue;
                const range = document.createRange();
                range.selectNodeContents(walker.currentNode);
                for (const box of range.getClientRects()) {
                    if (box.width && !lines.some(y => Math.abs(y - box.top) < 2))
                        lines.push(box.top);
                }
            }
            if (lines.length > 1) errors.push('wrapped text: ' + name);
            return r;
        });
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
                const a = rects[i], b = rects[j];
                if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
                    Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)
                    errors.push('overlap: ' + i + '/' + j);
            }
        }
        if (desktop && rects.some(r =>
            Math.abs((r.top+r.bottom)/2 - (bounds.top+bounds.bottom)/2)>2))
            errors.push('desktop row misalignment');
        return errors;
    }""")


@pytest.mark.parametrize("width", [320, 390, 768, 1024, 1200, 1201, 1280, 1440, 1920])
def test_nav_009_header_geometry(homepage, width):
    homepage.set_viewport_size({"width": width, "height": 900})
    homepage.evaluate("document.fonts.ready")
    assert not (errors := header_errors(homepage)), errors


@pytest.mark.parametrize("css, expected", [
    (".ai-nav-cta { transform: translateY(80px) !important; }", "outside header"),
    (".nav-links a { width: 55px; white-space: normal !important; }", "wrapped text"),
    (".ai-nav-cta { transform: translateX(-80px) !important; }", "overlap"),
])
def test_nav_010_geometry_detects_faults(homepage, css, expected):
    assert not header_errors(homepage)
    # Disable animation before mutation so geometry is sampled at the
    # injected position rather than during the CSS transform transition.
    homepage.add_style_tag(content=".site-header * { transition: none !important; }")
    homepage.evaluate("document.querySelector('.ai-nav-cta').getBoundingClientRect()")
    homepage.add_style_tag(content=css)
    errors = header_errors(homepage)
    assert any(expected in error for error in errors), (
        f"Expected {expected!r}; observed {errors!r}; injected CSS: {css}"
    )


def test_nav_011_short_mobile_menu(homepage, site_url):
    homepage.set_viewport_size({"width": 390, "height": 320})
    toggle = homepage.locator(".nav-toggle")
    toggle.click()
    menu = homepage.locator(".nav-menu")
    assert menu.evaluate("(el) => el.getBoundingClientRect().bottom <= innerHeight + 1")
    assert menu.evaluate("(el) => el.scrollHeight > el.clientHeight")
    homepage.keyboard.press("Escape")
    expect(toggle).to_be_focused()
    expect(toggle).to_have_attribute("aria-expanded", "false")
    toggle.click()
    menu.get_by_role("link", name="Ask Dorsal AQ").click()
    expect(homepage).to_have_url(site_url + "/assistant.html")
