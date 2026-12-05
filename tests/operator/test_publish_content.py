"""Windows PowerShell integration tests; no network or production credentials."""
import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[2]
PS = shutil.which("powershell.exe")
pytestmark = pytest.mark.skipif(not PS, reason="Windows PowerShell 5.1 required")


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root, text=True).strip()


@pytest.fixture
def repo(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    for name in ("scripts", "content"):
        (root / name).mkdir()
    for name in ("scripts/publish-content.ps1", "scripts/content-edit.mjs",
                 "scripts/content-gate.mjs", "content/site.json", "index.html", ".gitignore"):
        shutil.copyfile(ROOT / name, root / name)
    # The acceptance gate is deliberately simulated, never a live browser run.
    (root / "scripts/content-acceptance.ps1").write_text(
        "exit 17\n", encoding="ascii")
    git(root, "init", "-b", "main")
    git(root, "config", "user.email", "test@example.invalid")
    git(root, "config", "user.name", "Regression")
    git(root, "remote", "add", "origin",
        "https://github.com/AnthonyVinokur/dorsalaq-website.git")
    git(root, "add", ".")
    git(root, "commit", "-m", "fixture")
    # Deny all Git transports, including accidental fetch/push.
    git(root, "config", "protocol.allow", "never")
    return root


def run(root, *args):
    env = os.environ.copy()
    for key in list(env):
        if key.startswith(("NETLIFY_", "GH_", "GITHUB_")):
            env.pop(key)
    env["GIT_ALLOW_PROTOCOL"] = ""
    return subprocess.run(
        [PS, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
         "-File", str(root / "scripts/publish-content.ps1"), *args],
        cwd=root, env=env, text=True, capture_output=True, timeout=60)


def assert_stopped(result, message):
    assert result.returncode != 0, result.stdout
    assert message.lower() in (result.stdout + result.stderr).lower()


def test_no_changes(repo):
    result = run(repo, "-DryRun")
    assert result.returncode == 0, result.stderr
    assert "NO_CHANGES" in result.stdout


def test_direct_preview_is_read_only(repo):
    result = run(repo, "-Id", "product-video-description", "-Text", "Preview", "-DryRun")
    assert result.returncode == 0, result.stderr
    assert "DRY_RUN" in result.stdout
    assert git(repo, "status", "--porcelain") == ""


def test_unknown_id(repo):
    assert_stopped(run(repo, "-Id", "unknown", "-Text", "Preview", "-DryRun"),
                   "Unknown or non-ordinary")


def test_missing_text(repo):
    assert_stopped(run(repo, "-Id", "product-video-description", "-DryRun"), "Provide both")


def test_unauthorized_file(repo):
    (repo / "unexpected.js").write_text("unexpected")
    assert_stopped(run(repo, "-DryRun"), "Unauthorized change")


def test_unmanaged_html(repo):
    with (repo / "index.html").open("a", encoding="utf8") as stream:
        stream.write("<script>unexpected()</script>")
    assert_stopped(run(repo, "-DryRun"), "Unmanaged HTML change")


def test_wrong_origin(repo):
    git(repo, "remote", "set-url", "origin", "https://example.invalid/repo.git")
    assert_stopped(run(repo, "-DryRun"), "Unexpected origin")


def test_conflicting_modes(repo):
    assert_stopped(run(repo, "-DryRun", "-ValidateOnly"), "Choose one")


def test_local_gate_failure_preserves_edit(repo):
    result = run(repo, "-Id", "product-video-description", "-Text",
                 "Regression replacement", "-ValidateOnly")
    assert_stopped(result, "Failed: powershell")
    manifest = json.loads((repo / "content/site.json").read_text(encoding="utf8"))
    assert any(p["text"] == "Regression replacement" for p in manifest["pages"])
    assert git(repo, "branch", "--show-current") == "main"


def test_resume_missing_state(repo):
    result = run(repo, "-Resume")
    assert result.returncode != 0
    assert git(repo, "status", "--porcelain") == ""


@pytest.mark.parametrize("status,branch,head,message", [
    ("PUBLISHED", "main", "HEAD", "Already published"),
    ("PREPARED", "wrong-branch", "HEAD", "Resume requires"),
    ("PREPARED", "main", "0" * 40, "Resume requires"),
])
def test_resume_rejects_invalid_state(repo, status, branch, head, message):
    audit = repo / "audit/publication"
    audit.mkdir(parents=True)
    state = {"status": status, "branch": branch,
             "head": git(repo, "rev-parse", "HEAD") if head == "HEAD" else head,
             "base": git(repo, "rev-parse", "HEAD"), "error": ""}
    (audit / "publication-state.json").write_text(json.dumps(state), encoding="ascii")
    assert_stopped(run(repo, "-Resume"), message)


def test_resume_conflicting_edit(repo):
    assert_stopped(run(repo, "-Resume", "-Id", "product-video-description",
                       "-Text", "Replacement"), "Resume cannot edit")


def test_parser(repo):
    script = str(repo / "scripts/publish-content.ps1").replace("'", "''")
    command = ("$t=$null;$e=$null;"
               "[System.Management.Automation.Language.Parser]::ParseFile("
               f"'{script}',[ref]$t,[ref]$e)|Out-Null;"
               "$e|Out-String|Write-Host;if($e.Count){exit 1}")
    result = subprocess.run([PS, "-NoProfile", "-Command", command],
                            capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stdout + result.stderr


def test_classification_change(repo):
    path = repo / "content/site.json"
    manifest = json.loads(path.read_text(encoding="utf8"))
    manifest["pages"][0]["classification"] = "sensitive"
    path.write_text(json.dumps(manifest), encoding="utf8")
    assert_stopped(run(repo, "-DryRun"), "Unauthorized manifest change")


def test_resume_dirty_tree(repo):
    audit = repo / "audit/publication"
    audit.mkdir(parents=True)
    head = git(repo, "rev-parse", "HEAD")
    state = {"status": "PREPARED", "branch": "main", "head": head,
             "base": head, "error": ""}
    (audit / "publication-state.json").write_text(json.dumps(state), encoding="ascii")
    (repo / "unexpected.txt").write_text("preserve")
    assert_stopped(run(repo, "-Resume"), "Resume requires")
    assert (repo / "unexpected.txt").read_text() == "preserve"
