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
