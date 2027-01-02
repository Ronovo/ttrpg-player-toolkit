"""Portfolio login: the shared package's /sso routes, who is logged in, logging out, and what the page is told.
The ronovo_portfolio_auth package is optional. Without it the toolkit runs with login off."""
from flask import Flask, abort, current_app, jsonify, redirect, request, session

try:
    from ronovo_portfolio_auth import portfolio_sso, web_session
except ImportError:
    portfolio_sso = web_session = None

# The toolkit's id with the portfolio, which login tokens are issued to.
APP_ID = "ttrpg-toolkit"
# Names the session cookie, toolkit_session, and the setting that holds its key, TOOLKIT_SECRET_KEY.
SESSION_NAME = "toolkit"
# Requests that change something must carry this header. A form on another site cannot add it, and a script
# there cannot either without a CORS preflight this server never grants.
SAME_SITE_HEADER = "X-Requested-With"
SAME_SITE_VALUE = "fetch"
READ_ONLY_METHODS = ("GET", "HEAD", "OPTIONS")


def available() -> bool:
    """Whether portfolio login can be on: the package is installed and its two settings are set."""
    return portfolio_sso is not None and portfolio_sso.enabled()


def account() -> str | None:
    """The id of the portfolio account logged in on this session, or None."""
    return session.get("portfolio_sub") if current_app.config["PORTFOLIO_LOGIN"] else None


def require_account() -> str:
    """The id of the logged-in account; 401 when nobody is logged in."""
    owner = account()
    if owner is None:
        abort(401)
    return owner


def check_same_site() -> None:
    """Runs before every request. The portfolio's own post to /sso/callback is outside /api/ and stays open."""
    changes = request.method not in READ_ONLY_METHODS and request.path.startswith("/api/")
    if changes and request.headers.get(SAME_SITE_HEADER) != SAME_SITE_VALUE:
        abort(403)


def logged_in(portfolio_account):
    session.clear()
    session.permanent = True
    session["portfolio_sub"] = portfolio_account["sub"]
    session["portfolio_user"] = portfolio_account["username"]
    return redirect("/")


def refused(reason):
    session["login_error"] = portfolio_sso.LOGIN_MESSAGES[reason]
    return redirect("/")


def add_routes(app: Flask) -> None:
    """With login off there is no session, so only /api/me is added, to tell the page so."""
    enabled = app.config["PORTFOLIO_LOGIN"]
    app.before_request(check_same_site)

    @app.get("/api/me")
    def me():
        if not enabled:
            return jsonify(enabled=False)
        response = jsonify(enabled=True, username=session.get("portfolio_user"),
                           portfolioUrl=portfolio_sso.portfolio_url(), loginError=session.pop("login_error", None))
        response.headers["Cache-Control"] = "no-store"
        return response

    if not enabled:
        return
    web_session.configure(app, SESSION_NAME, app.config["DATA_DIR"])
    portfolio_sso.add_flask_routes(app, APP_ID, logged_in, refused)

    @app.post("/api/logout")
    def logout():
        session.clear()
        return "", 204
