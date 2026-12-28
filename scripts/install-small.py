"""Run with the project's ASR Python. Usage: install-small.py sample.wav [downloaded model.bin]."""
import hashlib, os, pathlib, re, shutil, subprocess, sys, json
from pathlib import Path

def install():
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    sample = Path(sys.argv[1]).resolve(strict=True)
    root = Path(__file__).resolve().parents[1]
    env = root / ".env"
    original = env.read_bytes()
    target = root.parent / "whisper-models" / "faster-whisper-small"
    target.mkdir(parents=True, exist_ok=True)
    revision = "536b0662742c02347bc0e980a01041f333bce120"
    expected = "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671"
    cached = Path.home()/".cache/huggingface/hub/models--Systran--faster-whisper-small/snapshots"/revision
    for name in ["config.json","tokenizer.json","vocabulary.txt","model.bin"]:
        src = cached/name
        if name == "model.bin" and len(sys.argv)>2:
            src = Path(sys.argv[2])
        if not src.is_file():
            from huggingface_hub import hf_hub_download
            src = Path(hf_hub_download("Systran/faster-whisper-small",name,revision=revision))
        if name == "model.bin":
            with src.open("rb") as f:
                if hashlib.file_digest(f,"sha256").hexdigest()!=expected:
                    raise ValueError("Invalid model checksum")
        if src.resolve() != (target/name).resolve():
            shutil.copyfile(src,target/name)
    worker = re.search(rb"(?m)^ASR_SCRIPT=([^\r\n]+)",original)[1].decode().strip('"')
    result = subprocess.run([sys.executable,worker,"--model",str(target)],input=sample.read_bytes(),
        stdout=subprocess.PIPE,check=True,timeout=20,env=dict(os.environ,PYTHONUTF8="1"))
    if not json.loads(result.stdout)["text"].strip():
        raise ValueError("Empty transcription")
    updated,n = re.subn(rb"(?m)^ASR_MODEL=[^\r\n]*",lambda _: b"ASR_MODEL="+bytes(str(target),"utf8"),original)
    if n!=1 or env.read_bytes()!=original:
        raise ValueError("Check .env before retrying")
    temp=root/".env.small.tmp"
    with temp.open("xb") as f:
        f.write(updated)
    temp.replace(env)
    print("Small verified and configured. Restart the server.")

if __name__=="__main__":
    install()
