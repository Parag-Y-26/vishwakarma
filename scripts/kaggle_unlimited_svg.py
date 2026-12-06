# ==============================================================================
# VISHWAKARMA — 1-Cell Kaggle Free GPU Launcher for baidu/Unlimited-SVG
# ==============================================================================
# How to use:
#   1. Open Kaggle -> Create -> New Notebook
#   2. Right sidebar -> Accelerator: GPU T4 x2 (or GPU P100) | Internet: ON
#   3. Paste this entire script into a single code cell and click Run
#   4. Copy the printed https://*.trycloudflare.com/v1 URL into:
#      Vishwakarma -> Provider Settings -> baidu/Unlimited-SVG Endpoint
# ==============================================================================

import os
import re
import subprocess
import time
import urllib.request

MODEL_ID = "baidu/Unlimited-SVG"
PORT = 8000

print("[1/4] Installing vLLM and Cloudflare Tunnel (no account required)...")
subprocess.run(
    ["pip", "install", "-q", "--upgrade", "vllm", "huggingface_hub"],
    check=True,
)
if not os.path.exists("/usr/local/bin/cloudflared"):
    subprocess.run(
        [
            "wget",
            "-q",
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
            "-O",
            "/usr/local/bin/cloudflared",
        ],
        check=True,
    )
    os.chmod("/usr/local/bin/cloudflared", 0o755)

print(f"[2/4] Starting vLLM server for {MODEL_ID} on port {PORT} (FP16 for Kaggle T4/P100)...")
env = os.environ.copy()
env["CUDA_VISIBLE_DEVICES"] = "0"
env["VLLM_USE_V2_MODEL_RUNNER"] = "0"

vllm_log = open("/tmp/vllm_unlimited_svg.log", "w")
vllm_proc = subprocess.Popen(
    [
        "vllm",
        "serve",
        MODEL_ID,
        "--served-model-name",
        MODEL_ID,
        "--dtype",
        "float16",
        "--trust-remote-code",
        "--enforce-eager",
        "--max-model-len",
        "16384",
        "--gpu-memory-utilization",
        "0.90",
        "--host",
        "0.0.0.0",
        "--port",
        str(PORT),
    ],
    env=env,
    stdout=vllm_log,
    stderr=subprocess.STDOUT,
)

print("[3/4] Waiting for baidu/Unlimited-SVG to finish loading into GPU VRAM (2-4 mins)...")
ready = False
for i in range(180):
    if vllm_proc.poll() is not None:
        print("vLLM exited unexpectedly. Last logs:")
        with open("/tmp/vllm_unlimited_svg.log") as f:
            print(f.read()[-2000:])
        raise RuntimeError("vLLM failed to start")
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/v1/models", timeout=2) as r:
            if r.status == 200:
                ready = True
                break
    except Exception:
        pass
    if i % 10 == 0 and i > 0:
        print(f"  still loading... ({i * 2}s elapsed)")
    time.sleep(2)

if not ready:
    raise TimeoutError("Timed out waiting for vLLM server to become ready.")

print("[4/4] Opening public Cloudflare Tunnel...")
tunnel_proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", f"http://127.0.0.1:{PORT}"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
)

public_url = None
for line in tunnel_proc.stdout:
    match = re.search(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com", line)
    if match:
        public_url = match.group(0)
        break

if not public_url:
    raise RuntimeError("Could not obtain trycloudflare.com tunnel URL.")

endpoint = f"{public_url}/v1"
print("\n" + "=" * 68)
print("  VISHWAKARMA UNLIMITED-SVG ENDPOINT IS LIVE!")
print("  Paste this URL into Vishwakarma -> Settings -> Unlimited-SVG:")
print(f"\n    {endpoint}\n")
print("  Keep this Kaggle cell running while using image-to-SVG in chat.")
print("=" * 68 + "\n")

# Keep notebook cell alive while serving
try:
    while vllm_proc.poll() is None and tunnel_proc.poll() is None:
        time.sleep(30)
except KeyboardInterrupt:
    print("Shutting down Vishwakarma Unlimited-SVG server...")
finally:
    tunnel_proc.terminate()
    vllm_proc.terminate()
