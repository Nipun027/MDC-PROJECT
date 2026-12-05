
from flask import Flask, jsonify, request

app = Flask(__name__)

# Basic request size limit for the backend.
# Document processing remains in the browser.
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    return response


@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "project": "DocuFind AI",
        "message": "Backend is running successfully.",
        "status": "success",
        "processing": "local browser processing"
    })


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({
        "status": "healthy",
        "service": "DocuFind AI Backend"
    })


@app.route("/api/search", methods=["POST"])
def search():
    data = request.get_json(silent=True) or {}

    query = data.get("query", "")

    if not isinstance(query, str):
        return jsonify({
            "status": "error",
            "message": "Search query must be text."
        }), 400

    query = query.strip()

    if not query:
        return jsonify({
            "status": "error",
            "message": "Please provide a search query."
        }), 400

    return jsonify({
        "status": "success",
        "query": query,
        "message": (
            "The backend received your search query. "
            "Document search is currently performed locally in the browser."
        ),
        "results": []
    })


@app.errorhandler(413)
def request_too_large(error):
    return jsonify({
        "status": "error",
        "message": "The request is too large."
    }), 413


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=5000,
        debug=False
    )
