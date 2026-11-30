from playwright.sync_api import expect


API = "**/api/ask-dorsalaq-public"


def mock_answer(page, **overrides):
    payload = {
        "response": "U.S. Patent 10,549,829",
        "answer_status": "ANSWER_GENERATED",
        "knowledge_version": "1.0.0",
        "retrieved_sources": [
            {
                "title": "United States patent",
                "url": "https://dorsalaq.dev/#patent",
            }
        ],
    }

    payload.update(overrides)

    page.route(
        API,
        lambda route: route.fulfill(
            status=200,
            json=payload,
        ),
    )


def submit_question(page, question="What patent?"):
    page.locator("#question").fill(question)
    page.locator("#submit-question").click()


def test_assistant_page_loads(assistant_page):
    page = assistant_page

    expect(
        page.get_by_role("heading", name="Ask Dorsal AQ")
    ).to_be_visible()

    expect(page.locator("#question")).to_be_visible()
    expect(page.locator("#answer-panel")).to_be_hidden()


def test_empty_question_disables_submit(assistant_page):
    expect(
        assistant_page.locator("#submit-question")
    ).to_be_disabled()


def test_short_question_disables_submit(assistant_page):
    page = assistant_page

    page.locator("#question").fill("x")

    expect(page.locator("#submit-question")).to_be_disabled()


def test_valid_question_enables_submit(assistant_page):
    page = assistant_page

    page.locator("#question").fill("What patent?")

    expect(page.locator("#submit-question")).to_be_enabled()


def test_character_counter_updates(assistant_page):
    page = assistant_page

    page.locator("#question").fill("What patent?")

    expect(
        page.locator("#character-count")
    ).to_have_text("12 / 400 characters")


def test_suggested_question_populates_input(assistant_page):
    page = assistant_page

    page.get_by_role(
        "button",
        name="What is the patent number?",
    ).click()

    expect(page.locator("#question")).to_have_value(
        "What is the patent number?"
    )


def test_successful_answer_is_displayed(assistant_page):
    page = assistant_page

    mock_answer(page)
    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()

    expect(page.locator("#answer-text")).to_have_text(
        "U.S. Patent 10,549,829"
    )


def test_retrieved_source_is_displayed(assistant_page):
    page = assistant_page

    mock_answer(page)
    submit_question(page)

    link = page.get_by_role(
        "link",
        name="United States patent",
    )

    expect(link).to_be_visible()

    expect(link).to_have_attribute(
        "href",
        "https://dorsalaq.dev/#patent",
    )

    expect(link).to_have_attribute(
        "rel",
        "noopener noreferrer",
    )


def test_unsafe_source_is_not_rendered(assistant_page):
    page = assistant_page

    mock_answer(
        page,
        retrieved_sources=[
            {
                "title": "Unsafe source",
                "url": "javascript:alert(1)",
            }
        ],
    )

    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()
    expect(page.locator("#answer-sources")).to_be_hidden()


def test_model_html_is_rendered_as_text(assistant_page):
    page = assistant_page

    payload = '<img src=x onerror="window.injected=true">'

    mock_answer(page, response=payload)

    submit_question(page)

    expect(page.locator("#answer-text")).to_have_text(payload)

    expect(
        page.locator("#answer-text img")
    ).to_have_count(0)

    assert page.evaluate("window.injected") is None


def test_insufficient_context_is_displayed(assistant_page):
    page = assistant_page

    mock_answer(
        page,
        response=(
            "I cannot verify that from the "
            "approved Dorsal AQ information."
        ),
        answer_status="INSUFFICIENT_CONTEXT",
        retrieved_sources=[],
    )

    submit_question(page, "What is the capital of France?")

    expect(page.locator("#answer-panel")).to_be_visible()

    expect(
        page.locator("#request-status")
    ).to_contain_text("limited information")

    expect(page.locator("#answer-sources")).to_be_hidden()


def test_disabled_service_message(assistant_page):
    page = assistant_page

    submit_question(page)

    expect(
        page.locator("#request-status")
    ).to_contain_text("currently unavailable")

    expect(page.locator("#answer-panel")).to_be_hidden()
    expect(page.locator("#submit-question")).to_be_enabled()


def test_quota_rejection_message(assistant_page):
    page = assistant_page

    page.route(
        API,
        lambda route: route.fulfill(
            status=429,
            json={"error": "rate_limit_exceeded"},
        ),
    )

    submit_question(page)

    expect(
        page.locator("#request-status")
    ).to_contain_text("request limit")

    expect(page.locator("#submit-question")).to_be_enabled()


def test_provider_failure_message(assistant_page):
    page = assistant_page

    page.route(
        API,
        lambda route: route.fulfill(
            status=502,
            json={"error": "model_provider_error"},
        ),
    )

    submit_question(page)

    expect(
        page.locator("#request-status")
    ).to_contain_text("temporarily unavailable")


def test_network_failure_message(assistant_page):
    page = assistant_page

    page.route(API, lambda route: route.abort())

    submit_question(page)

    expect(
        page.locator("#request-status")
    ).to_contain_text("temporarily unavailable")

    expect(page.locator("#question")).to_be_enabled()


def test_request_contains_no_evaluation_credentials(assistant_page):
    page = assistant_page
    captured = []

    def intercept(route):
        captured.append(route.request)

        route.fulfill(
            status=200,
            json={
                "response": "Patent answer",
                "answer_status": "ANSWER_GENERATED",
            },
        )

    page.route(API, intercept)

    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()

    assert len(captured) == 1

    request = captured[0]

    assert request.method == "POST"
    assert "authorization" not in request.headers
    assert "x-evaluation-token" not in request.headers

    assert request.post_data_json == {
        "question": "What patent?"
    }


def test_mobile_layout_has_no_horizontal_overflow(assistant_page):
    page = assistant_page

    page.set_viewport_size({
        "width": 390,
        "height": 844,
    })

    expect(page.locator("#question")).to_be_visible()

    assert page.evaluate(
        "document.documentElement.scrollWidth <= window.innerWidth"
    )


def test_safety_and_privacy_notice_is_visible(assistant_page):
    notice = assistant_page.locator(".notice")

    expect(notice).to_contain_text("diving safety")
    expect(notice).to_contain_text("confidential information")


def test_keyboard_navigation_reaches_question(assistant_page):
    page = assistant_page

    page.locator("#question").focus()

    expect(page.locator("#question")).to_be_focused()

    page.keyboard.type("What patent?")
    page.keyboard.press("Tab")

    expect(page.locator("#submit-question")).to_be_focused()


def test_back_to_website_link(assistant_page):
    expect(
        assistant_page.get_by_role(
            "link",
            name="Back to website",
        )
    ).to_have_attribute("href", "/")


def test_duplicate_submission_is_blocked_while_busy(assistant_page):
    page = assistant_page
    requests = []

    def intercept(route):
        requests.append(route.request.url)

        assert page.locator("#submit-question").is_disabled()
        assert page.locator("#question").is_disabled()

        page.evaluate("""
            document.getElementById("assistant-form")
                .dispatchEvent(new Event("submit", {
                    bubbles: true,
                    cancelable: true
                }));
        """)

        route.fulfill(
            status=200,
            json={
                "response": "Patent answer",
                "answer_status": "ANSWER_GENERATED",
            },
        )

    page.route(API, intercept)

    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()
    expect(page.locator("#submit-question")).to_be_enabled()
    expect(page.locator("#question")).to_be_enabled()

    assert len(requests) == 1


def test_blob_source_is_not_rendered(assistant_page):
    page = assistant_page

    mock_answer(
        page,
        retrieved_sources=[
            {
                "title": "Unsafe blob source",
                "url": "blob:https://dorsalaq.dev/example",
            }
        ],
    )

    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()
    expect(page.locator("#answer-sources")).to_be_hidden()
    expect(page.locator("#answer-sources a")).to_have_count(0)


def test_mixed_sources_render_only_approved_links(assistant_page):
    page = assistant_page

    mock_answer(
        page,
        retrieved_sources=[
            {
                "title": "Approved patent source",
                "url": "https://dorsalaq.dev/#patent",
            },
            {
                "title": "Unsafe blob source",
                "url": "blob:https://dorsalaq.dev/example",
            },
            {
                "title": "Unsafe credential source",
                "url": "https://user:password@dorsalaq.dev/",
            },
            {
                "title": "Unsafe external source",
                "url": "https://example.com/",
            },
        ],
    )

    submit_question(page)

    expect(page.locator("#answer-panel")).to_be_visible()
    expect(page.locator("#answer-sources a")).to_have_count(1)

    approved = page.get_by_role(
        "link",
        name="Approved patent source",
    )

    expect(approved).to_be_visible()

    expect(approved).to_have_attribute(
        "href",
        "https://dorsalaq.dev/#patent",
    )
