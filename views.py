#rotas 
from app import app, render_template, request, jsonify
from app import ask_opencode

@app.route("/")
def homepage():
    return render_template("homepage.html")

@app.route("/ask", methods=["POST"])
def ask():
    data = request.get_json(silent=True) or {}
    user_prompt = data.get("prompt")
    history = data.get("history", [])

    if not isinstance(user_prompt, str) or not user_prompt.strip():
        return jsonify({"error": "Prompt não fornecido"}), 400

    try:
        ai_reply = ask_opencode(user_prompt.strip(), history)
        return jsonify({"reply": ai_reply})
    except Exception as e:
        return jsonify({"error": str(e)}), 500