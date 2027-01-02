"""用临时文件系统实跑 release.sh，不使用网络、系统服务或现有部署目录。"""

from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import pwd
import sqlite3
import stat
import subprocess
import tarfile
import tempfile
import threading
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "deploy/release.sh"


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
        self.db = self.root / "private" / "kumoma.db"
        self.db.parent.mkdir(mode=0o700)
        self.snapshots = self.db.parent / "snapshots"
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
        put(self.fake / "curl", """
[[ ${!#} == http://127.0.0.1:9432/api/health ]]
version=$(cat "$API/app/main.py")
echo "$version" >> "$LOG.health"
if [[ $FAIL == unhealthy || ( $FAIL == health && $version == "$NEXT" ) ]]; then
    echo '{"status":"error"}'
else
    echo '{"status":"ok"}'
fi
""", True)
        put(self.fake / "systemctl", """
if [[ $1 == is-active && $3 == qa-api ]] && ! grep -q '^restart ' "$LOG"; then
    case "$FAIL" in
        active-missing) exit 0 ;;
        unknown-state) exit 1 ;;
        *) exit 3 ;;  # 模拟尚未启动的服务
    esac
fi
if [[ $1 == restart ]]; then
    echo "restart $(cat "$API/app/main.py") $(cat "$API/.venv/version")" >> "$LOG"
    if [[ -f $DB && $(cat "$API/app/main.py") == "$NEXT" ]]; then
        python3 -B -c 'import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute("INSERT INTO posts VALUES (99)")' "$DB"
    fi
    [[ $FAIL != restart || $(cat "$API/app/main.py") == old ]]
fi
""", True)
        # 原子交换、哈希资产清理与健康检查解析均使用真实的 Python。
        put(self.fake / "base-python", """
case "$1 $2" in
    '-I -c') realpath "$API/../bin/base-python" ;;
    '-I -B')
        [[ $4 == 'from qcloud_cos import CosConfig, CosS3Client' && -f $(dirname "$0")/../cos ]] ;;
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
            if [[ " $* " == *" cos-python-sdk-v5 "* ]]; then
                echo cos >> "$LOG"
                if [[ $FAIL != missing-cos ]]; then touch "$envdir/cos"; fi
            fi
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
        self.target = self.api / "release.env"
        self.write_target()

    def write_target(self, mode="personal", storage="local", origin="https://pilot.kumoma.test"):
        put(self.target, f"KUMOMA_MODE={mode}\nKUMOMA_SITE_URL={origin}\nKUMOMA_MEDIA_STORAGE={storage}\n")

    def release(self, version, deps, fail="", *, deploy_user=None):
        package = self.root / "package"
        put(package / "dist/index.html", version)
        put(package / "dist/static-posts.json", "[{}]" if fail == "demo-post" else "[]")
        metadata = package / "dist/kumoma-mode.json"
        if fail == "no-meta":
            metadata.unlink(missing_ok=True)
        else:
            put(metadata, json.dumps({"mode": "demo" if fail == "mode" else "personal",
                                     "origin": "https://pilot.kumoma.test"}))
        validator = SCRIPT.parents[1] / "backend/app/release_target.py"
        put(package / "backend/app/release_target.py", validator.read_text())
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
        probes = self.root / "steps.health"
        probes.write_text("")
        script = SCRIPT
        identity = {}
        if deploy_user:
            # WSL 常以 root 启动。只将临时发布副本交给无特权账号，不依赖外层源码目录权限。
            script = self.fake / "release.sh"
            for path in (self.root, *self.root.rglob("*")):
                os.chown(path, deploy_user.pw_uid, deploy_user.pw_gid)
            identity = dict(user=deploy_user.pw_uid, group=deploy_user.pw_gid, extra_groups=[])
        result = subprocess.run(
            ["/bin/bash", script, archive, digest, self.web, self.api, "qa-api", "9432", self.db],
            env=dict(PATH=f"{self.fake}:/usr/bin:/bin", LOG=str(self.log), API=str(self.api),
                     FAIL=fail, NEXT=version, DB=str(self.db)),
            capture_output=True, text=True, timeout=20, **identity,
        )
        self.assertEqual(result.returncode == 0, not fail, result.stdout + result.stderr)
        self.probes = probes.read_text().splitlines()
        self.stderr = result.stderr
        self.stdout = result.stdout
        if fail != "unhealthy":
            self.assertEqual(list(self.root.rglob(".release.*")), [])
            self.assertEqual(len(list(self.api.glob(".venv-release.*"))), int(self.venv.is_symlink()))
        return self.log.read_text().splitlines()

    def assign_data_owner(self):
        if os.geteuid() == 0:
            owner = pwd.getpwnam("nobody")
            self.root.chmod(0o711)
            for path in (self.db.parent, self.db):
                os.chown(path, owner.pw_uid, owner.pw_gid)

    def test_snapshot_command(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TABLE posts AS SELECT 7 AS id")
        self.assign_data_owner()
        result = subprocess.run(["/bin/bash", SCRIPT, "--snapshot", self.db],
                                capture_output=True, text=True, check=True, timeout=10)
        copy, = self.snapshots.iterdir()
        self.assertEqual(result.stdout.strip(), str(copy))
        self.assertEqual(copy.stat().st_uid, self.db.parent.stat().st_uid)
        self.assertEqual(stat.S_IMODE(copy.stat().st_mode), 0o600)
        with closing(sqlite3.connect(copy)) as saved:
            self.assertEqual(saved.execute("SELECT id FROM posts").fetchall(), [(7,)])

    def test_non_owner_snapshot_uses_fixed_sudo_command(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TABLE posts AS SELECT 7 AS id")
        # 只在属主判断时返回非部署账号目录，所有真实文件读写仍在临时库完成。
        put(self.fake / "dirname", """
if [[ $1 == "$DB" ]]; then echo /; else exec /usr/bin/dirname "$@"; fi
""", True)
        put(self.fake / "sudo", """
[[ $1 == -n ]]; shift
if [[ $1 == -u ]]; then
    [[ $# == 5 && $2 == kumoma && $3 == /usr/local/libexec/kumoma-release && $4 == --snapshot && $5 == "$DB" ]]
    echo snapshot >> "$LOG"
    exec /bin/bash "$API/../bin/release.sh" --snapshot "$DB"
fi
exec "$@"
""", True)
        put(self.fake / "release.sh", SCRIPT.read_text())
        user = pwd.getpwnam("nobody") if os.geteuid() == 0 else None
        self.assertEqual(self.release("v2", "one", deploy_user=user), ["snapshot", "restart v2 one"])
        copy, = self.snapshots.iterdir()
        with closing(sqlite3.connect(copy)) as saved:
            self.assertEqual(saved.execute("SELECT * FROM posts").fetchall(), [(7,)])

    def test_missing_database_blocks_active_service_before_switch(self):
        for state in ("active-missing", "unknown-state"):
            with self.subTest(state=state):
                self.assertEqual(self.release("v2", "two", state), ["install"])
                self.assertIn("-DatabasePath", self.stderr)
                self.assertIn("KUMOMA_DB_PATH", self.stderr)
                self.assertFalse(self.venv.is_symlink())
                self.assertEqual((self.web / "index.html").read_text(), "old")
                self.assertEqual((self.api / "app/main.py").read_text(), "old")
                self.assertFalse(self.db.exists())

    def test_closed_wal_database_snapshot(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute("PRAGMA journal_mode=WAL").fetchone()[0], "wal")
            db.execute("CREATE TABLE posts AS SELECT 7 AS id")
        self.assertFalse(Path(str(self.db) + "-wal").exists())
        self.assign_data_owner()
        self.assertEqual(self.release("v2", "one"), ["restart v2 one"])
        copy, = self.snapshots.iterdir()
        self.assertEqual(copy.stat().st_uid, self.db.parent.stat().st_uid)
        with closing(sqlite3.connect(copy)) as saved:
            self.assertEqual(saved.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
            self.assertEqual(saved.execute("SELECT * FROM posts").fetchall(), [(7,)])

    def test_snapshot_includes_wal_and_rollback_keeps_new_data(self):
        with closing(sqlite3.connect(self.db)) as live:
            self.assertEqual(live.execute("PRAGMA journal_mode=WAL").fetchone()[0], "wal")
            live.execute("PRAGMA wal_autocheckpoint=0")
            with live:
                live.execute("CREATE TABLE posts (id INTEGER)")
                live.execute("INSERT INTO posts VALUES (7)")
            self.assertGreater(Path(str(self.db) + "-wal").stat().st_size, 0)
            self.assertEqual(self.release("v2", "two", "health"),
                             ["install", "restart v2 two", "restart old one"])
            copy, = self.snapshots.iterdir()
            self.assertIn(str(copy), self.stdout)
            self.assertIn(str(copy), self.stderr)
            self.assertIn("不覆盖数据库", self.stderr)
            self.assertEqual(stat.S_IMODE(self.snapshots.stat().st_mode), 0o700)
            self.assertEqual(stat.S_IMODE(copy.stat().st_mode), 0o600)
            with closing(sqlite3.connect(copy.as_uri() + "?mode=ro", uri=True)) as saved:
                self.assertEqual(saved.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
                self.assertEqual(saved.execute("SELECT * FROM posts").fetchall(), [(7,)])
            self.assertEqual(live.execute("SELECT * FROM posts").fetchall(), [(7,), (99,)])

    def test_snapshot_rotation_only_prunes_this_database(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TABLE posts (id INTEGER)")
        put(self.snapshots / "other.sqlite3", "unrelated")
        put(self.snapshots / "kumoma.db.pre-manual.sqlite3", "manual")
        for i in range(6):
            self.assertEqual(self.release(f"v{i}", "one"), [f"restart v{i} one"])
        files = sorted(self.snapshots.glob("kumoma.db.pre-20*.sqlite3"))
        self.assertEqual(len(files), 5)
        self.assertEqual(len(list(self.snapshots.iterdir())), 7)
        for i, path in enumerate(files, 1):
            with closing(sqlite3.connect(path)) as saved:
                self.assertEqual(saved.execute("SELECT count(*) FROM posts").fetchone()[0], i)

    def test_broken_database_stops_before_first_switch(self):
        put(self.db, "invalid database")
        self.assertEqual(self.release("v2", "two", "snapshot"), ["install"])
        self.assertEqual((self.api / "app/main.py").read_text(), "old")
        self.assertFalse(self.venv.is_symlink())
        self.assertEqual(self.db.read_text(), "invalid database")
        self.assertEqual(list(self.snapshots.iterdir()), [])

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
            self.assertFalse(self.db.exists())
            self.assertFalse(self.snapshots.exists())
            self.assertEqual(self.assets(), ["old", "v2"])
            self.assertEqual(self.release("v3", "two"), ["restart v3 two"])
            self.assertEqual(self.assets(), ["v2", "v3"])
            self.assertEqual(self.release("v4", "three"), ["install", "restart v4 three"])
            self.assertEqual(self.assets(), ["v3", "v4"])
            self.assertEqual(self.release("v5", "four", "health"),
                             ["install", "restart v5 four", "restart v4 three"])
            self.assertEqual(self.probes, ["v5"] * 12 + ["v4"])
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

    def test_rollback_preserves_diagnostics_if_old_api_also_unhealthy(self):
        self.assertEqual(self.release("v2", "two", "unhealthy"),
                         ["install", "restart v2 two", "restart old one"])
        self.assertEqual(self.probes, ["v2"] * 12 + ["old"] * 12)
        self.assertEqual((self.api / "app/main.py").read_text(), "old")
        self.assertIn("严重告警", self.stderr)
        self.assertIn("/api/health", self.stderr)
        preserved = list(self.root.rglob(".release.*"))
        self.assertEqual(len(preserved), 2)
        for directory in preserved:
            self.assertIn(str(directory), self.stderr)
        self.assertEqual(len(list(self.api.glob(".venv-release.*"))), 1)

    def test_release_target_preflight_runs_before_install_snapshot_and_first_switch(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TABLE posts AS SELECT 1 AS id")
        for fail in ["no-target", "bad-target", "mode", "origin", "no-meta", "demo-post"]:
            with self.subTest(fail=fail):
                self.write_target()
                if fail == "no-target":
                    self.target.unlink()
                if fail == "bad-target":
                    put(self.target, "KUMOMA_MODE=personal\nKUMOMA_JWT_SECRET=never-print\n")
                if fail == "origin":
                    self.write_target(origin="https://another.test")
                self.assertEqual(self.release("v2", "two", fail), [])
                self.assertIn("发布目标", self.stderr)
                self.assertNotIn("never-print", self.stderr)
                self.assertEqual((self.api / "app/main.py").read_text(), "old")
                self.assertFalse(self.snapshots.exists())
                self.assertEqual(self.probes, [])

    def test_cos_deps_are_installed_and_checked_before_switch(self):
        self.write_target(storage="cos")
        put(self.api / ".env", "\ufeffKUMOMA_MEDIA_STORAGE= COS \nKUMOMA_COS_SECRET_KEY=never-print")
        self.assertEqual(self.release("v2", "one", "missing-cos"), [])
        self.assertIn("cos-python-sdk-v5", self.stderr)
        self.assertEqual(self.release("v2", "two", "missing-cos"), ["install", "cos"])
        self.assertNotIn("never-print", self.stderr)
        self.assertIn("cos-python-sdk-v5", self.stderr)
        self.assertEqual((self.api / "app/main.py").read_text(), "old")
        self.assertEqual(self.release("v2", "two"), ["install", "cos", "restart v2 two"])
        self.assertEqual(self.release("v3", "two"), ["restart v3 two"])
        # 密钥文件不可见时仍按同一发布目标检查 COS。切换为本地图床后不再安装。
        (self.api / ".env").unlink()
        self.assertEqual(self.release("v4", "three"), ["install", "cos", "restart v4 three"])
        self.write_target()
        put(self.api / ".env", "KUMOMA_MEDIA_STORAGE=local")
        self.assertEqual(self.release("v5", "four"), ["install", "restart v5 four"])
        self.assertFalse((self.venv / "cos").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
