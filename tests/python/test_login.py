import importlib
import os
import sys
import unittest
from unittest import mock

from server import login, storage
from tests.python.helpers import SAME_SITE, log_in, make_app


class PortfolioOffTests(unittest.TestCase):
    def test_login_is_off_without_the_portfolio_settings(self):
        app = make_app(self, SECRET_KEY=None)
        client = app.test_client()
        self.assertEqual(client.get("/api/me").get_json(), {"enabled": False})
        self.assertEqual(client.get("/sso/login").status_code, 404)
        self.assertEqual(client.post("/api/logout", headers=SAME_SITE).status_code, 405)
        self.assertEqual(os.listdir(app.config["DATA_DIR"]), [storage.DATABASE])

    def test_runs_with_login_off_when_the_auth_package_is_not_installed(self):
        with mock.patch.dict(sys.modules, {"ronovo_portfolio_auth": None}):
            importlib.reload(login)
        self.addCleanup(importlib.reload, login)
        client = make_app(self, portfolio=True).test_client()
        self.assertEqual(client.get("/api/me").get_json(), {"enabled": False})
        self.assertEqual(client.get("/sso/login").status_code, 404)
        self.assertEqual(client.get("/api/dice").status_code, 401)
        self.assertEqual(client.get("/api/sheet").status_code, 401)


class PortfolioLoginTests(unittest.TestCase):
    def setUp(self):
        self.client = make_app(self, portfolio=True).test_client()

    def test_tells_the_page_who_is_logged_in(self):
        before = self.client.get("/api/me")
        self.assertEqual(before.get_json(), {"enabled": True, "username": None, "portfolioUrl": "http://portfolio.test",
                                             "loginError": None})
        self.assertEqual(before.headers["Cache-Control"], "no-store")
        landed = log_in(self.client)
        self.assertEqual((landed.status_code, landed.location), (302, "/"))
        self.assertEqual(self.client.get("/api/me").get_json()["username"], "ronovo")

    def test_logout_needs_the_same_site_header_and_forgets_the_account(self):
        log_in(self.client)
        self.assertEqual(self.client.post("/api/logout").status_code, 403)
        self.assertEqual(self.client.get("/api/me").get_json()["username"], "ronovo")
        self.assertEqual(self.client.post("/api/logout", headers=SAME_SITE).status_code, 204)
        self.assertIsNone(self.client.get("/api/me").get_json()["username"])
        with self.client.session_transaction() as kept:
            self.assertEqual(dict(kept), {})

    def test_a_login_starts_from_an_empty_session(self):
        self.client.post("/sso/callback", data={"state": "nope", "token": "any"})
        log_in(self.client)
        self.assertEqual(self.client.get("/api/me").get_json(), {
            "enabled": True, "username": "ronovo", "portfolioUrl": "http://portfolio.test", "loginError": None})

    def test_every_change_under_api_needs_the_same_site_header(self):
        self.assertEqual(self.client.post("/api/no-such-route").status_code, 403)
        self.assertEqual(self.client.post("/api/no-such-route", headers=SAME_SITE).status_code, 405)

    def test_a_refused_login_leaves_one_message_for_the_page(self):
        stale = self.client.post("/sso/callback", data={"state": "nope", "token": "any"})
        self.assertEqual((stale.status_code, stale.location), (302, "/"))
        self.assertEqual(self.client.get("/api/me").get_json()["loginError"], "Your portfolio login expired. Try again.")
        self.assertIsNone(self.client.get("/api/me").get_json()["loginError"])
        bad_token = log_in(self.client, aud="casino")
        self.assertEqual(bad_token.location, "/")
        self.assertEqual(self.client.get("/api/me").get_json()["loginError"],
                         "That portfolio login didn't check out. Try again.")
        self.assertIsNone(self.client.get("/api/me").get_json()["username"])
