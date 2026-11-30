from pathlib import Path
import tomllib

import pytest


ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / "netlify.toml"

REQUIRED_ROUTES = (
    "/assistant.html",
    "/assistant",
    "/assistant/",
)

EXPECTED_CSP = (
    "default-src 'none'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "connect-src 'self'; "
    "img-src 'self'; "
    "font-src 'self'; "
    "base-uri 'none'; "
    "form-action 'none'; "
    "frame-ancestors 'none'; "
    "object-src 'none'"
)

EXPECTED_HEADERS = {
    "Content-Security-Policy": EXPECTED_CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": (
        "camera=(), microphone=(), geolocation=()"
    ),
}


@pytest.fixture(scope="module")
def config():
    with CONFIG_PATH.open("rb") as file:
        return tomllib.load(file)


@pytest.fixture(scope="module")
def header_rules(config):
    return config["headers"]


def get_route_headers(rules, route):
    matches = [
        rule["values"]
        for rule in rules
        if rule["for"] == route
    ]

    assert len(matches) == 1, (
        f"Expected exactly one header rule for {route}"
    )

    return matches[0]


def test_hdr_001_canonical_route(header_rules):
    assert get_route_headers(
        header_rules, "/assistant.html"
    )


def test_hdr_002_extensionless_route(header_rules):
    assert get_route_headers(
        header_rules, "/assistant"
    )


def test_hdr_003_trailing_slash_route(header_rules):
    assert get_route_headers(
        header_rules, "/assistant/"
    )


def test_hdr_004_identical_route_policies(header_rules):
    canonical = get_route_headers(
        header_rules, "/assistant.html"
    )

    for route in REQUIRED_ROUTES:
        assert get_route_headers(
            header_rules, route
        ) == canonical


def test_hdr_005_exact_csp_policy(header_rules):
    for route in REQUIRED_ROUTES:
        headers = get_route_headers(
            header_rules, route
        )

        assert headers["Content-Security-Policy"] == EXPECTED_CSP


def test_hdr_006_required_security_headers(header_rules):
    for route in REQUIRED_ROUTES:
        assert get_route_headers(
            header_rules, route
        ) == EXPECTED_HEADERS


def test_hdr_007_build_configuration(config):
    assert config["build"]["command"] == (
        "node scripts/build-public.mjs"
    )

    assert config["build"]["publish"] == "dist"


def test_hdr_008_function_configuration(config):
    assert config["functions"]["directory"] == (
        "netlify/functions"
    )

    assert config["functions"]["included_files"] == [
        "knowledge/approved-facts.json"
    ]
