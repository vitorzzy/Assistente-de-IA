from flask import Flask, render_template, request, jsonify
from services.opencode import ask_opencode


app = Flask(__name__)

from views import *

if __name__ == "__main__":
    app.run(debug=True)