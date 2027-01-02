"""生产启动必须根据服务实际配置确认图床依赖，测试不连接 COS。"""
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


class StorageStartup(unittest.TestCase):
    def test_production_requires_sdk_only_for_cos(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        local = Settings(
            password="test", secret="test", production=True, db=root / "test.db",
            uploads=root / "uploads", manifest=root / "static-posts.json", site_url="https://site.test",
        )
        local.manifest.write_text("[]", encoding="utf-8")
        (root / "kumoma-mode.json").write_text('{"mode":"demo","origin":"https://site.test"}')
        cos = replace(
            local, media_storage="cos", cos_bucket="test-123", cos_region="ap-shanghai",
            cos_secret_id="mock-id", cos_secret_key="mock-key", cos_cdn_base="https://example.test",
        )
        with patch.dict("sys.modules", {"qcloud_cos": None}):
            with self.assertRaisesRegex(RuntimeError, "cos-python-sdk-v5"):
                with TestClient(create_app(cos)):
                    self.fail("缺失 SDK 时不应接受访问")
            self.assertFalse(local.db.exists())
            with TestClient(create_app(local)) as client:
                self.assertEqual(client.get("/api/health").json()["status"], "ok")

        sdk = MagicMock()
        with patch.dict("sys.modules", {"qcloud_cos": sdk}), TestClient(create_app(cos)) as client:
            self.assertEqual(client.get("/api/health").json()["status"], "ok")
            sdk.CosS3Client.assert_called_once()
            self.assertFalse(sdk.CosS3Client.return_value.method_calls)
