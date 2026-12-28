"""用临时文件系统实跑 release.sh，不使用网络、系统服务或现有部署目录。"""

import hashlib
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import threading
import unittest


def put(path, data, script=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(("#!/bin/bash\nset -eu\n" if script else "") + data)
    if script:
        path.chmod(0o755)


class Release(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="kumoma-release-", dir="/tmp")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.web, self.api = self.root / "dist", self.root / "backend"
        self.venv = self.api / ".venv"
        self.log = self.root / "steps"
        self.fake = self.root / "bin"
        put(self.fake / "sudo", '[[ $1 == -n ]]; shift; exec "$@"', True)
        for name in ("nginx", "sleep"):
            put(self.fake / name, "exit 0", True)
        put(self.fake / "stat", """
if [[ $FAIL == pre-restart && ${!#} == "$API"/.release.*/backend/app ]]; then exit 4; fi
exec /usr/bin/stat "$@"
""", True)
        put(self.fake / "curl", """[[ $FAIL != health ]]; echo '{"status":"ok"}'""", True)
        put(self.fake / "systemctl", """
if [[ $1 == restart ]]; then
    echo "restart $(cat "$API/app/main.py") $(cat "$API/.venv/version")" >> "$LOG"
    [[ $FAIL != restart || $(cat "$API/app/main.py") == old ]]
fi
""", True)
        # 仅模拟 venv、pip，原子交换、哈希资产清理与健康检查解析均使用真实的 Python。
        put(self.fake / "base-python", """
case "$1 $2" in
    '-I -c') realpath "$API/../bin/base-python" ;;
    '-m venv')
        [[ $0 != "$API/.venv/bin/python" ]] || exit 5
        dest=${!#}
        mkdir -p "$dest/bin"
        cp "$0" "$dest/bin/python" ;;
    '-m pip')
        envdir=$(realpath "$(dirname "$0")/..")
        if [[ $3 == install ]]; then
            [[ $envdir != "$(realpath "$API/.venv")" ]] || { echo '改写了在线环境' >&2; exit 4; }
            echo install >> "$LOG"
            cat "${!#}" > "$envdir/version"
            [[ $FAIL != install ]]
        else
            [[ $3 == check && -s $envdir/version && $FAIL != check ]]
        fi ;;
    *) exec python3 "$@" ;;
esac
""", True)
        (self.venv / "bin").mkdir(parents=True)
        (self.venv / "bin/python").hardlink_to(self.fake / "base-python")
        put(self.web / "index.html", "old")
        put(self.web / "_astro/app.12345678.js", "old")
        put(self.web / "_astro/unhashed.js", "exclude")
        put(self.api / "app/main.py", "old")
        put(self.venv / "version", "one")
        put(self.api / "requirements.txt", "one")

    def release(self, version, deps, fail=""):
        package = self.root / "package"
        put(package / "dist/index.html", version)
        put(package / "dist/static-posts.json", "[]")
        put(package / "dist/resume/index.html", version)
        put(package / "backend/app/main.py", version)
        put(package / "backend/requirements.txt", deps)
        archive = self.root / "release.tgz"
        with tarfile.open(archive, "w:gz") as bundle:
            put(package / "asset", version)
            bundle.add(package / "dist", "dist")
            bundle.add(package / "asset", f"dist/_astro/app.{version:0>8}.js")
            bundle.add(package / "backend", "backend")
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        self.log.write_text("")
        script = Path(__file__).resolve().parents[1] / "deploy/release.sh"
        result = subprocess.run(
            ["/bin/bash", script, archive, digest, self.web, self.api, "qa-api", "9432"],
            env=dict(PATH=f"{self.fake}:/usr/bin:/bin", LOG=str(self.log), API=str(self.api), FAIL=fail),
            capture_output=True, text=True, timeout=20,
        )
        self.assertEqual(result.returncode == 0, not fail, result.stdout + result.stderr)
        self.assertEqual(list(self.root.rglob(".release.*")), [])
        self.assertEqual(len(list(self.api.glob(".venv-release.*"))), int(self.venv.is_symlink()))
        return self.log.read_text().splitlines()

    def test_switch(self):
        stop, missing = threading.Event(), []

        def reader():
            while not stop.wait(0.0005):
                for path in (self.web / "index.html", self.api / "app/main.py", self.venv / "version"):
                    if not path.is_file():
                        missing.append(path)

        watcher = threading.Thread(target=reader)
        watcher.start()
        try:
            self.assertEqual(self.release("v2", "two"), ["install", "restart v2 two"])
            self.assertEqual(self.assets(), ["old", "v2"])
            self.assertEqual(self.release("v3", "two"), ["restart v3 two"])
            self.assertEqual(self.assets(), ["v2", "v3"])
            self.assertEqual(self.release("v4", "three"), ["install", "restart v4 three"])
            self.assertEqual(self.assets(), ["v3", "v4"])
            self.assertEqual(self.release("v5", "four", "health"),
                             ["install", "restart v5 four", "restart v4 three"])
            self.assertEqual(self.assets(), ["v3", "v4"])
        finally:
            stop.set()
            watcher.join()
        self.assertEqual(missing, [])

    def assets(self):
        return sorted(f.read_text() for f in (self.web / "_astro").iterdir())

    def test_rollback(self):
        for failure in ("install", "check", "pre-restart", "restart", "health"):
            with self.subTest(failure=failure):
                expected = ["install"]
                if failure == "pre-restart":
                    expected.append("restart old one")
                elif failure in {"restart", "health"}:
                    expected.extend(["restart v2 two", "restart old one"])
                self.assertEqual(self.release("v2", "two", failure), expected)
                self.assertFalse(self.venv.is_symlink())
                for path, value in [(self.venv / "version", "one"), (self.api / "app/main.py", "old"),
                                    (self.web / "index.html", "old"), (self.api / "requirements.txt", "one")]:
                    self.assertEqual(path.read_text(), value)


if __name__ == "__main__":
    unittest.main(verbosity=2)
