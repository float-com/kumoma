"""核对 CSDN 本地备份，或在独立临时目录预演。不会加载站点环境或连接 COS。"""
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.csdn_migration import ArchiveError, migrate


def serve(workspace: Path, port: int) -> None:
    """仅映射已核验的图片。台账、数据库与目录列表均不对外提供。"""
    from fastapi import FastAPI, HTTPException
    from fastapi.responses import FileResponse
    from starlette.middleware.trustedhost import TrustedHostMiddleware
    import uvicorn

    ledger = json.loads((workspace / "ledger.json").read_bytes())
    allowed = {item["url"] for item in ledger["objects"]}
    app = FastAPI(openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.get("/uploads/{month}/{name}")
    def picture(month: str, name: str):
        if f"/uploads/{month}/{name}" not in allowed:
            raise HTTPException(404)
        return FileResponse(workspace / "uploads" / month / name, headers={"X-Content-Type-Options": "nosniff"})

    uvicorn.run(app, host="127.0.0.1", port=port, access_log=False)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, epilog=(
        '私有允许名单 JSON 格式 {"manifest_sha256":"完整摘要","counts":{"public":1,"private":1,'
        '"read_need_vip":1,"restricted_images":1},"samples":{"文章数字ID":"已复核的桌面 Markdown 完整 SHA-256"}}。'
        '只列出实际存在的权限类别，允许名单、预演目录均应在仓库外。'))
    parser.add_argument("--archive", type=Path, required=True, help="包含 manifest.json 的原始归档根目录")
    parser.add_argument("--organized", type=Path, required=True, help="包含各专栏与图片的整理目录")
    parser.add_argument("--allowlist", type=Path, required=True, help="仓库外的私有允许名单 JSON")
    parser.add_argument("--workers", type=int, default=2, choices=range(1, 5))
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="全量校验并生成预演计划，不写文件")
    mode.add_argument("--stage-a-preview", action="store_true", help="只将允许名单中的公开样稿写入预演库")
    parser.add_argument("--workspace", type=Path, help="系统临时目录下的独立空目录或同一次预演目录")
    parser.add_argument("--serve", type=int, metavar="PORT", help="预演后在 127.0.0.1 前台提供 /uploads/ 图片")
    args = parser.parse_args()
    if args.stage_a_preview != bool(args.workspace):
        parser.error("仅 --stage-a-preview 需要并接受 --workspace")
    if args.serve is not None and (not args.stage_a_preview or not 1 <= args.serve <= 65535):
        parser.error("--serve 仅适用于隔离预演，端口范围为 1 到 65535")
    try:
        report = migrate(args.archive, args.organized, args.allowlist, workspace=args.workspace, workers=args.workers)
    except ArchiveError as exc:
        parser.exit(1, f"已停止预演。{exc}\n")
    except Exception as exc:
        # 第三方解析器、系统异常常含原始路径、片段或文件名，不回显到公开日志。
        parser.exit(1, f"已停止预演，请在本地检查文件、格式和目录权限（{type(exc).__name__}）。\n")
    print(json.dumps(report, indent=2), flush=True)
    if args.serve:
        serve(args.workspace, args.serve)


if __name__ == "__main__":
    main()
