#!/usr/bin/env python3
"""3uFPSync - Run the 3uTools AirFair registration/auth sync flow, then install an IPA.

Ported from https://github.com/khanhduytran0/3uFPSync (run.py), which is pinned to
pymobiledevice3==11.77.0 -- the same version bundled in this plugin's venv.

Adapted for the DSH panel: accepts <udid> <ipa_path> from index.js and installs the
user-selected IPA instead of the hardcoded LocalDevVPN app.
"""
import argparse
import asyncio
import binascii
import os
import plistlib
import struct
import sys
import time
import zipfile
from pathlib import Path

try:
    import requests
    from pymobiledevice3.lockdown import create_using_usbmux
    from pymobiledevice3.services.afc import AfcService
    from pymobiledevice3.services.installation_proxy import InstallationProxyService
except ModuleNotFoundError as exc:
    reqs = Path(__file__).resolve().parent / "requirements.txt"
    raise SystemExit(
        f"Missing dependency: {exc.name or 'required package'}\n"
        f"Install requirements with: python3 -m pip install -r {reqs}"
    ) from exc

URL = "https://a2-s.3u.com?pc_vs=9.01.010"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
MAGIC = 0x35467891
SCRIPT_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = SCRIPT_DIR / "artifacts"


class ServerUnavailableError(RuntimeError):
    """3uTools 中央授权服务器不可用（504/连接失败等）。"""


def log(message: str) -> None:
    print(message, flush=True)


def normalize_udid(value: str) -> str:
    value = value.strip()
    if "-" not in value and len(value) == 24:
        value = f"{value[:8]}-{value[8:]}"
    return value


async def ensure_app_installed(lockdown, bundle_id: str, ipa: Path) -> None:
    ipa = Path(ipa)
    async with InstallationProxyService(lockdown=lockdown) as proxy:
        if bundle_id:
            apps = await proxy.get_apps(application_type="Any", bundle_identifiers=[bundle_id])
            if bundle_id in apps:
                log(f"{bundle_id} already installed; skipping install.")
                return
        if not ipa.is_file():
            raise FileNotFoundError(f"IPA not found: {ipa}")
        log(f"Installing {ipa.name}...")
        await proxy.install_from_local(ipa)
        log(f"Installed {ipa.name}.")


def bundle_id_from_ipa(ipa: Path) -> str:
    """Best-effort read of CFBundleIdentifier from the IPA's Info.plist."""
    try:
        with zipfile.ZipFile(ipa) as zf:
            candidates = [n for n in zf.namelist()
                          if n.endswith("/Info.plist") and n.count("/") <= 2]
            for name in candidates:
                try:
                    info = plistlib.loads(zf.read(name))
                    bid = info.get("CFBundleIdentifier")
                    if isinstance(bid, str) and bid:
                        return bid
                except Exception:
                    continue
    except Exception:
        pass
    return ""


def crc16(data: bytes) -> int:
    return binascii.crc_hqx(data, 0) & 0xFFFF


def save(name: str, data: bytes) -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    path = ARTIFACTS_DIR / name
    with open(path, "wb") as f:
        f.write(data)
    log(f"saved {path.name} ({len(data)} bytes)")


def make_pack(region: bytes, kind: int) -> bytes:
    """12-byte header + region; CRC16 covers region; header[8:12] = len(region)."""
    crc = crc16(region)
    header = struct.pack("<IHHI", MAGIC, kind, crc, len(region))
    return header + region


def parse_pack(data: bytes):
    if len(data) < 12:
        raise ValueError(f"pack too short: {len(data)}")
    magic, kind, crc, length = struct.unpack_from("<IHHI", data, 0)
    if magic != MAGIC:
        raise ValueError(f"bad magic {magic:#x}")
    if len(data) < 12 + length:
        raise ValueError(f"truncated pack: header len {length}, have {len(data)-12}")
    region = data[12:12 + length]
    calc = crc16(region)
    if calc != crc:
        log(f"WARN crc mismatch header={crc:#x} calc={calc:#x}")
    return kind, crc, region


def http_post(session: requests.Session, region: bytes, kind: int, label: str) -> bytes:
    body = make_pack(region, kind)
    save(f"{label}_request.bin", body)
    try:
        r = session.post(
            URL,
            data=body,
            headers={
                "Expect": "",
                "User-Agent": USER_AGENT,
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "*/*",
            },
            timeout=15,
        )
    except requests.RequestException as exc:
        raise ServerUnavailableError(
            f"无法连接 3uTools 授权服务器 ({URL}): {exc}"
        ) from exc
    log(f"{label}: HTTP {r.status_code} len={len(r.content)}")
    save(f"{label}_response.bin", r.content)
    if r.status_code >= 500:
        raise ServerUnavailableError(
            f"3uTools 授权服务器返回 HTTP {r.status_code}（网关超时/服务暂不可用）。"
            "请等待官方恢复后重试；上游仓库今日也有相同报错的 issue #1。"
        )
    r.raise_for_status()
    return r.content


def step2(session: requests.Session, udid: str):
    udid_ascii = udid.replace("-", "").encode("ascii")
    region = struct.pack("<I", len(udid_ascii)) + udid_ascii
    data = http_post(session, region, 0x64D2, "step2")
    if len(data) < 12 or data[:4] != struct.pack("<I", MAGIC):
        raise RuntimeError(f"bad step2 response: {data.hex()}")
    if data[4] == 0xC9:
        raise RuntimeError(f"step2 error code {data[5]:#x}: {data.hex()}")
    kind, _, payload = parse_pack(data)
    log(f"step2 response kind={kind:#x} region={len(payload)}")
    if kind == 0x64CB:
        value = struct.unpack_from("<I", payload, 0)[0]
        grappa_len = struct.unpack_from("<I", payload, 4)[0]
        grappa = payload[8:8 + grappa_len]
        log(f"step2 value={value:#x} grappa={len(grappa)}")
        return value, grappa
    raise RuntimeError(f"unexpected step2 kind {kind:#x} region={payload.hex()}")


async def recv_plist(service, label: str, timeout: float = 5.0):
    try:
        reply = await asyncio.wait_for(service.recv_plist(endianity="<"), timeout)
        command = reply.get("Command") if isinstance(reply, dict) else type(reply).__name__
        log(f"{label}: {command}")
        return reply
    except asyncio.TimeoutError:
        log(f"{label}: <idle>")
        return None


async def atc_requesting_sync(lockdown, grappa: bytes):
    service = await lockdown.start_lockdown_service("com.apple.atc")
    for i in range(10):
        reply = await recv_plist(service, f"atc startup[{i}]")
        if reply is None:
            break
        if reply.get("Command") == "SyncAllowed":
            break
    request = {
        "Command": "RequestingSync",
        "Session": 1,
        "Params": {
            "HostInfo": {
                "SyncHostName": "pc",
                "SyncedDataclasses": [],
                "Version": "12.6.0.100",
                "Grappa": bytes(grappa),
                "LibraryID": "5AC547BA5322B210",
            },
            "Dataclasses": ["Keybag"],
            "DataclassAnchors": {},
        },
    }
    save("requesting_sync.plist", plistlib.dumps(request, fmt=plistlib.FMT_BINARY))
    await service.send_plist(request, endianity="<", fmt=plistlib.FMT_BINARY)
    log("sent RequestingSync")
    ready = None
    for i in range(12):
        reply = await recv_plist(service, f"atc after_requesting_sync[{i}]", timeout=5.0)
        if reply is None:
            break
        command = reply.get("Command") if isinstance(reply, dict) else None
        if command == "ReadyForSync":
            ready = reply
            break
        if command in ("SyncFailed", "SyncFinished"):
            raise RuntimeError(f"ATC {command}: {reply}")
    if ready is None:
        raise RuntimeError("no ReadyForSync reply")
    info = ready.get("Params", {}).get("DeviceInfo", {})
    ready_grappa = info.get("Grappa")
    if not isinstance(ready_grappa, bytes):
        raise RuntimeError("no DeviceInfo.Grappa in ReadyForSync")
    log(f"ready grappa={len(ready_grappa)}")
    return service, ready_grappa


def build_step3_region(device_type, key_type_support, step2_value,
                       udid_hex: str, cert: bytes, ready_grappa: bytes,
                       rq: bytes, rq_sig: bytes) -> bytes:
    udid_bytes = bytes.fromhex(udid_hex)
    parts = [
        struct.pack("<IIII", device_type, key_type_support, step2_value, len(udid_bytes)),
        udid_bytes,
        struct.pack("<I", len(cert)), cert,
        struct.pack("<I", len(ready_grappa)), ready_grappa,
        struct.pack("<I", len(rq)), rq,
        struct.pack("<I", len(rq_sig)), rq_sig,
    ]
    return b"".join(parts)


def parse_step3_response(data: bytes):
    if len(data) >= 6 and data[:4] == struct.pack("<I", MAGIC) and data[4] == 0xC9:
        log(f"step3 error code {data[5]:#x}")
        return 0xC9, {"code": data[5], "raw": data}
    kind, _, region = parse_pack(data)
    log(f"step3 response kind={kind:#x} region={len(region)}")
    if kind == 0x64CD:
        pos = 0
        rs_len = struct.unpack_from("<I", region, pos)[0]; pos += 4
        rs = region[pos:pos + rs_len]; pos += rs_len
        sig_len = struct.unpack_from("<I", region, pos)[0]; pos += 4
        rs_sig = region[pos:pos + sig_len]; pos += sig_len
        num_len = struct.unpack_from("<I", region, pos)[0]; pos += 4
        numbers = region[pos:pos + num_len]; pos += num_len
        log(f"step3 rs={len(rs)} rs.sig={len(rs_sig)} numbers_len={num_len}")
        return kind, {"rs": rs, "rs_sig": rs_sig, "numbers": numbers}
    if kind == 0x64CF:
        if len(region) >= 4:
            n = struct.unpack_from("<i", region, 0)[0]
            message = region[4:4 + n]
        else:
            message = region
        return kind, {"message": message}
    return kind, {"region": region}


async def run_sync(udid: str, ipa_path: str) -> int:
    started = time.time()
    ipa = Path(ipa_path)
    udid = normalize_udid(udid)
    if not ipa.is_file():
        log(f"IPA not found: {ipa}")
        return 1
    log("=" * 50)
    log("Starting 3uFPSync")
    log(f"Device: {udid}")
    log(f"IPA: {ipa}")
    log("=" * 50)

    lockdown = await create_using_usbmux(serial=udid)
    http = requests.Session()
    value, grappa = step2(http, udid)

    service = None
    try:
        service, ready_grappa = await atc_requesting_sync(lockdown, grappa)

        async with AfcService(lockdown) as afc:
            rq_path = "/AirFair/sync/afsync.rq"
            rq_sig_path = "/AirFair/sync/afsync.rq.sig"
            rq = await afc.get_file_contents(rq_path)
            rq_sig = await afc.get_file_contents(rq_sig_path)
            log(f"AFC read afsync.rq={len(rq)} afsync.rq.sig={len(rq_sig)}")
            save("afsync.rq", rq)
            save("afsync.rq.sig", rq_sig)

            fp = await lockdown.get_value(domain="com.apple.mobile.iTunes")
            device_type = fp["FairPlayDeviceType"]
            key_type_support = fp["KeyTypeSupportVersion"]
            cert = fp["FairPlayCertificate"]
            log(f"FairPlayDeviceType={device_type} KeyTypeSupportVersion={key_type_support} cert={len(cert)}")

            region = build_step3_region(
                device_type, key_type_support, value, udid.replace("-", ""),
                cert, ready_grappa, rq, rq_sig,
            )
            resp = http_post(http, region, 0x64CC, "step3")
            kind, parsed = parse_step3_response(resp)
            if kind != 0x64CD:
                log("step3 FAILED: " + str({k: (v.hex() if isinstance(v, bytes) else v) for k, v in parsed.items()}))
                return 2
            rs = parsed["rs"]
            rs_sig = parsed["rs_sig"]
            save("afsync.rs", rs)
            save("afsync.rs.sig", rs_sig)

            await afc.set_file_contents("/AirFair/sync/afsync.rs", rs)
            await afc.set_file_contents("/AirFair/sync/afsync.rs.sig", rs_sig)
            log("AFC wrote afsync.rs + afsync.rs.sig")

        finish = {
            "Command": "FinishedSyncingMetadata",
            "Session": 1,
            "Params": {
                "SyncTypes": {"VoiceMemo": 1, "Ringtone": 1, "Media": 1},
                "DataclassAnchors": {"Data": "0", "Book": "0", "Media": "0"},
            },
        }
        save("finished_syncing_metadata.plist", plistlib.dumps(finish, fmt=plistlib.FMT_BINARY))
        await service.send_plist(finish, endianity="<", fmt=plistlib.FMT_BINARY)
        log("sent FinishedSyncingMetadata")
        for i in range(5):
            reply = await recv_plist(service, f"atc after_finished[{i}]", timeout=3.0)
            if reply is None:
                break
        log(f"Sync flow done in {time.time() - started:.2f}s")
    finally:
        if service is not None:
            await service.close()

    bundle_id = bundle_id_from_ipa(ipa)
    log(f"IPA bundle id: {bundle_id or '(unknown)'}")
    await ensure_app_installed(lockdown, bundle_id, ipa)
    log("=" * 50)
    log("3uFPSync completed successfully!")
    log("=" * 50)
    return 0


async def main(udid: str, ipa_path: str) -> int:
    return await run_sync(udid, ipa_path)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python run_sync.py <udid> <ipa_path>")
        sys.exit(1)
    try:
        result = asyncio.run(main(sys.argv[1], sys.argv[2]))
    except ServerUnavailableError as exc:
        log(f"同步失败：{exc}")
        sys.exit(3)
    sys.exit(result)
