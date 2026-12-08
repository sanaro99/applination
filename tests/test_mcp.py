"""Exercise the public MCP transport and application tracker as two tenants."""
from datetime import timedelta

from fastapi.testclient import TestClient

import server.db as db
from server.time_utils import utc_now

from .test_authz import app_env, users  # noqa: F401


_MODERN = "2026-07-28"
_LEGACY = "2025-11-25"


def _connection(account, *, can_write=False):
    response = account["client"].post("/api/mcp-connections", json={"name": "Test client", "can_write": can_write})
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def _rpc(client, token=None, *, method="tools/list", origin=None, path="/api/mcp", params=None,
         revision=_MODERN, tool_header=None):
    headers = {"Accept": "application/json, text/event-stream"}
    params = dict(params or {})
    if revision == _MODERN:
        headers.update({"MCP-Protocol-Version": revision, "Mcp-Method": method})
        params["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": revision,
            "io.modelcontextprotocol/clientInfo": {"name": "test-client", "version": "1"},
            "io.modelcontextprotocol/clientCapabilities": {},
        }
        if method == "tools/call":
            headers["Mcp-Name"] = tool_header or params["name"]
    elif method != "initialize":
        headers["MCP-Protocol-Version"] = revision
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    if origin is not None:
        headers["Origin"] = origin
    return client.post(path, headers=headers, json={
        "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
    })


def _call(client, token, name, *, error=None, revision=_MODERN, **arguments):
    response = _rpc(client, token, method="tools/call", revision=revision,
                    params={"name": name, "arguments": arguments})
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    if error:
        assert result["isError"]
        assert error in result["content"][0]["text"]
        return None
    assert not result.get("isError"), result
    return result["structuredContent"]


def _job(**changes):
    return {
        "url": "https://jobs.ashbyhq.com/acme/01234567-0123-0123-0123-0123456789ab/application?utm_source=board",
        "company": "Acme", "title": "Platform Engineer", **changes,
    }


def test_mcp_authentication_scope_and_revocation(users, app_env):
    a, b = users["a"], users["b"]
    connection = _connection(a)
    token, conn_id = connection["token"], connection["id"]
    assert a["client"].get("/api/mcp-connections").json() == [{k: v for k, v in connection.items() if k != "token"}]
    assert b["client"].get("/api/mcp-connections").json() == []
    assert b["client"].delete(f"/api/mcp-connections/{conn_id}").status_code == 404

    with TestClient(app_env, base_url="http://localhost") as client:
        assert _rpc(client).status_code == 401
        assert _rpc(client, path="/api/mcp/").status_code == 401
        assert _rpc(client, token, origin="https://untrusted.example").status_code == 403
        assert client.get("/api/applications", headers={"Authorization": f"Bearer {token}"}).status_code == 401
        init = _rpc(client, token, method="initialize", revision=_LEGACY, params={
            "protocolVersion": _LEGACY, "capabilities": {},
            "clientInfo": {"name": "test-client", "version": "1"},
        })
        assert init.status_code == 200, init.text
        assert init.json()["result"]["protocolVersion"] == _LEGACY
        assert init.json()["result"]["serverInfo"]["name"] == "Applination"
        legacy = _call(client, token, "list_applications", revision=_LEGACY)
        assert [item["id"] for item in legacy["applications"]] == [a["data"]["app_id"]]
        tools = _rpc(client, token, path="/api/mcp/").json()["result"]["tools"]
        assert {tool["name"] for tool in tools if tool["annotations"]["readOnlyHint"]} == {
            "list_applications", "get_application",
        }
        result = _call(client, token, "list_applications")
        assert [item["id"] for item in result["applications"]] == [a["data"]["app_id"]]
        _call(client, token, "record_application", application=_job(), error="read-only")
        _call(client, token, "get_application", application_id=b["data"]["app_id"], error="application not found")

        with db.session() as s:
            row = s.get(db.McpConnection, conn_id)
            assert row.token_hash != token
            row.expires_at = utc_now() - timedelta(seconds=1)
            s.commit()
        assert _rpc(client, token).status_code == 401
        active = _connection(a)
        assert a["client"].delete(f"/api/mcp-connections/{active['id']}").status_code == 200
        assert _rpc(client, active["token"]).status_code == 401


def test_modern_discovery_tool_catalog_and_header_validation(users, app_env):
    token = _connection(users["a"], can_write=True)["token"]
    with TestClient(app_env, base_url="http://localhost") as client:
        discovery = _rpc(client, token, method="server/discover")
        assert discovery.status_code == 200, discovery.text
        discovered = discovery.json()["result"]
        assert _MODERN in discovered["supportedVersions"]
        assert discovered["_meta"]["io.modelcontextprotocol/serverInfo"]["name"] == "Applination"
        assert "mcp-session-id" not in discovery.headers

        listing = _rpc(client, token)
        assert listing.status_code == 200, listing.text
        assert listing.json()["result"]["ttlMs"] == 60_000
        assert listing.json()["result"]["cacheScope"] == "private"

        mismatch = _rpc(client, token, method="tools/call", tool_header="list_applications",
                        params={"name": "record_application", "arguments": {"application": _job()}})
        assert mismatch.status_code == 400, mismatch.text
        assert mismatch.json()["error"]["code"] == -32020
        remaining = _call(client, token, "list_applications")
        assert len(remaining["applications"]) == 1


def test_record_confirm_update_and_read_application_answers(users, app_env):
    a, b = users["a"], users["b"]
    token = _connection(a, can_write=True)["token"]
    answers = [{"question": "Why this role?", "answer": "I built a developer tool.\nI want to keep doing that work."}]
    with TestClient(app_env, base_url="http://localhost") as client:
        draft = _call(client, token, "record_application", application=_job(answers=answers))
        app_id = draft["id"]
        assert draft["status"] == "generated"
        assert draft["applied_at"] is None
        assert draft["path"] == f"/applications/{app_id}"
        assert "folder_rel" not in draft

        submitted = _call(client, token, "record_application", application=_job(
            url=draft["url"] + "?source=career-site", submitted=True,
        ))
        assert submitted["id"] == app_id
        assert submitted["status"] == "applied"
        assert submitted["applied_at"]

        updated = _call(client, token, "update_application", application_id=app_id,
                        changes={"status": "interviewing", "notes": "Recruiter screen", "tags": ["platform"]})
        assert updated["status"] == "interviewing"
        assert _call(client, token, "record_application", application=_job(submitted=True))["status"] == "interviewing"
        for name, body in [("update_application", {"changes": {"notes": "foreign"}}),
                           ("save_answers", {"answers": answers})]:
            _call(client, token, name, application_id=b["data"]["app_id"], error="application not found", **body)

        revised = [{"question": "why   this role?", "answer": "My updated answer."}]
        _call(client, token, "save_answers", application_id=app_id, answers=revised)
        detail = _call(client, token, "get_application", application_id=app_id)
        assert detail["notes"] == "Recruiter screen"
        assert len(detail["answers"]) == 1
        assert detail["answers"][0]["answer"] == revised[0]["answer"]
        assert detail["answers"][0]["source"] == "mcp"
        assert detail["answers"] == a["client"].get(f"/api/applications/{app_id}/recorded-answers").json()
        assert b["client"].get(f"/api/applications/{app_id}/recorded-answers").status_code == 404
        assert len(a["client"].get("/api/application-profile/answers").json()) == 1  # Reusable fixture only.

        result = _call(client, token, "list_applications", query="platform", status="interviewing", limit=1)
        assert [item["id"] for item in result["applications"]] == [app_id]
        assert result["next_offset"] is None


def test_distinct_query_requisitions_and_legacy_match(users, app_env):
    token = _connection(users["a"], can_write=True)["token"]
    legacy_id = users["a"]["data"]["app_id"]
    with db.session() as s:
        legacy = s.get(db.Application, legacy_id)
        legacy.url = "https://board.example/apply?jobId=123&utm_source=listing"
        s.commit()
    with TestClient(app_env, base_url="http://localhost") as client:
        matched = _call(client, token, "record_application", application=_job(url="https://board.example/apply?jobId=123"))
        new = _call(client, token, "record_application", application=_job(url="https://board.example/apply?jobId=124"))
        assert matched["id"] == legacy_id
        assert new["id"] != legacy_id
