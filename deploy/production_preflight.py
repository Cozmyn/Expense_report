#!/usr/bin/env python3
"""Read-only production configuration preflight for the expense platform.

Does not connect to databases, read .env files, print secret values, or deploy.
Passing this preflight is NOT production approval; manual gates remain mandatory.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import os
import re
import sys
from dataclasses import asdict, dataclass
from typing import Mapping
from urllib.parse import urlsplit


@dataclass(frozen=True)
class Finding:
    code: str
    severity: str
    message: str


def _value(config: Mapping[str, str], key: str) -> str:
    return str(config.get(key) or "").strip()


def _placeholder(value: str) -> bool:
    lowered = value.casefold()
    return any(part in lowered for part in ("replace-with", "changeme", "example-secret", "dummy-password"))


def _connection_parts(connection: str) -> dict[str, str]:
    entries: dict[str, str] = {}
    for entry in connection.split(";"):
        if "=" in entry:
            key, value = entry.split("=", 1)
            entries[key.strip().casefold().replace(" ", "")] = value.strip()
    return entries


def _is_https_origin(value: str) -> bool:
    try:
        parsed = urlsplit(value)
        return (
            parsed.scheme.casefold() == "https"
            and bool(parsed.hostname)
            and not parsed.username
            and not parsed.password
            and not parsed.query
            and not parsed.fragment
            and parsed.path in ("", "/")
        )
    except ValueError:
        return False


def _is_https_endpoint(value: str) -> bool:
    try:
        parsed = urlsplit(value)
        return (
            parsed.scheme.casefold() == "https"
            and bool(parsed.hostname)
            and not parsed.username
            and not parsed.password
        )
    except ValueError:
        return False


def _private_ocr_endpoint(value: str) -> bool:
    """Offline syntax gate, not a DNS or network reachability certification."""
    try:
        # Reject parser-dependent or credential-bearing URLs before parsing.
        if any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in value) or "\\" in value:
            return False
        parsed = urlsplit(value)
        if (parsed.scheme not in ("http", "https") or not parsed.hostname
                or parsed.username is not None or parsed.password is not None
                or "?" in value or "#" in value or parsed.path not in ("", "/")
                or (parsed.port is not None and not 1 <= parsed.port <= 65535)):
            return False
        host = parsed.hostname.lower()
        if "%" in host:
            return False
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            # Restrict DNS syntax to normal service names/internal suffixes.
            # Do not resolve DNS or imply that an internal-looking name is private.
            labels = host.split(".")
            if not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                       for label in labels) or len(host) > 253:
                return False
            if len(labels) == 1:
                return (bool(re.fullmatch(r"[a-z][a-z0-9-]*", host))
                        and host not in ("localhost", "localdomain")
                        and not host.startswith("0x"))
            return host.endswith((".internal", ".svc", ".svc.cluster.local")) and labels[0] != "localhost"
        # Explicit private deployment networks only, not loopback, shared
        # carrier space, link-local, reserved or public addresses.
        networks = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")
        return any(address.version == network.version and address in network
                   for network in map(ipaddress.ip_network, networks))
    except (ValueError, UnicodeError):
        return False


def check(config: Mapping[str, str]) -> list[Finding]:
    results: list[Finding] = []

    def block(code: str, message: str) -> None:
        results.append(Finding(code, "blocker", message))

    def warn(code: str, message: str) -> None:
        results.append(Finding(code, "manual", message))

    if _value(config, "ASPNETCORE_ENVIRONMENT") != "Production":
        block("ENVIRONMENT", "Production deployment must set ASPNETCORE_ENVIRONMENT=Production.")
    if _value(config, "Database__Provider") != "Postgres":
        block("DATABASE_PROVIDER", "Production must use the PostgreSQL provider.")

    connection = _value(config, "ConnectionStrings__Database")
    if not connection:
        block("DATABASE_CONNECTION", "A PostgreSQL connection configuration is required.")
    else:
        properties = _connection_parts(connection)
        mode = properties.get("sslmode", "").casefold().replace("-", "").replace(" ", "")
        if mode != "verifyfull":
            block("DATABASE_TLS_VERIFICATION", "Production PostgreSQL requires SSL Mode=VerifyFull (verified certificate and hostname).")
        if properties.get("trustservercertificate", "").casefold() in ("true", "yes", "1"):
            block("DATABASE_TLS_BYPASS", "Do not bypass PostgreSQL server certificate validation.")
        if _placeholder(connection):
            block("DATABASE_PLACEHOLDER", "Replace placeholder database credentials before deployment.")

    origin = _value(config, "Application__BaseUrl")
    if not _is_https_origin(origin):
        block("PUBLIC_ORIGIN", "Application__BaseUrl must be an HTTPS origin without credentials, query or fragment.")

    if _value(config, "Storage__Provider") != "S3":
        block("PRIVATE_OBJECT_STORAGE", "Production requires Storage__Provider=S3.")
    endpoint = _value(config, "Storage__Endpoint")
    if not _is_https_endpoint(endpoint):
        block("STORAGE_TLS", "Storage__Endpoint must be an HTTPS URL for production.")
    if not _value(config, "Storage__Bucket"):
        block("STORAGE_BUCKET", "Set a dedicated private object storage bucket.")
    for field in ("Storage__AccessKey", "Storage__SecretKey"):
        credential = _value(config, field)
        if not credential:
            block("STORAGE_CREDENTIALS", "Configure object storage credentials using the approved secret provider.")
            break
        if _placeholder(credential):
            block("STORAGE_PLACEHOLDER", "Replace placeholder object storage credentials.")
            break

    if not _value(config, "Scanner__Host"):
        block("ANTIVIRUS_SCANNER", "Configure a reachable private antivirus scanning service.")
    if _value(config, "Ocr__Enabled").casefold() != "true":
        block("OCR_REQUIRED", "Production acceptance requires the OCR service enabled and exercised on real documents.")
    ocr_endpoint = _value(config, "Ocr__ServiceUrl")
    if not ocr_endpoint:
        block("OCR_SERVICE_URL", "Configure an explicit private PaddleOCR service origin.")
    elif not _private_ocr_endpoint(ocr_endpoint):
        block("OCR_PRIVATE_ENDPOINT", "Use an internal PaddleOCR origin without credentials, public addresses or localhost.")
    else:
        warn("OCR_PRIVATE_ROUTING", "Verify private DNS resolution, service reachability and ingress/egress isolation in the actual deployment.")

    keys_dir = _value(config, "Data__Directory")
    if not keys_dir or not os.path.isabs(keys_dir):
        block("DATA_PROTECTION_KEYS", "Configure an absolute persistent protected directory for Data Protection keys.")
    else:
        warn("KEY_DURABILITY", "Verify that Data Protection keys survive rolling deployments and are backed up, encrypted, and permission-restricted.")

    session = _value(config, "Session__Minutes")
    if session:
        try:
            if int(session) <= 0:
                raise ValueError
        except ValueError:
            block("SESSION_TIMEOUT", "Session__Minutes must be a positive integer when set.")

    if not _value(config, "Smtp__Host") or not _value(config, "Smtp__From"):
        block("EMAIL_RECOVERY", "Production acceptance requires SMTP and a configured sender.")
    else:
        warn("SMTP_TEST", "Confirm SMTP STARTTLS, password recovery and actual notification delivery to an isolated test mailbox.")

    # Production refuses arbitrary forwarded headers: require explicit upstream IPs.
    proxies = _value(config, "ReverseProxy__KnownProxies")
    if not proxies:
        block("TRUSTED_PROXY", "Set ReverseProxy__KnownProxies to the actual ingress proxy IP addresses.")
    else:
        try:
            addresses = [ipaddress.ip_address(ip.strip()) for ip in proxies.split(",") if ip.strip()]
            if not addresses or any(ip.is_unspecified or ip.is_multicast for ip in addresses):
                raise ValueError
        except ValueError:
            block("TRUSTED_PROXY", "ReverseProxy__KnownProxies must be a comma-separated list of literal IP addresses.")
    warn("INGRESS_REVIEW", "Exercise HTTPS, original client IP, spoofed forwarded headers and rate limits through the real ingress.")
    warn("BACKUP_RESTORE", "Provide a timed PostgreSQL PITR, object storage, and Data Protection key restore rehearsal with agreed RPO/RTO.")
    warn("ERP_AND_OCR_ACCEPTANCE", "Finance must sign off real ERP golden files and representative OCR receipts.")
    warn("OPERATIONS", "Prove alerts, capacity, scanner downtime and incident runbooks on production-like infrastructure.")
    return results


def main(argv: list[str] | None = None, env: Mapping[str, str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Output redacted findings as JSON.")
    args = parser.parse_args(argv)
    findings = check(os.environ if env is None else env)
    blockers = [f for f in findings if f.severity == "blocker"]

    if args.json:
        print(json.dumps({
            "result": "blocked" if blockers else "configuration_preflight_passed_only",
            "blockers": len(blockers),
            "manual_reviews": len(findings) - len(blockers),
            "findings": [asdict(f) for f in findings],
        }, ensure_ascii=False, indent=2))
    else:
        print(f"Configuration preflight: {len(blockers)} blocker(s), {len(findings) - len(blockers)} manual review(s).")
        for f in findings:
            print(f"[{f.severity.upper()}] {f.code}: {f.message}")
        print("No secrets were printed. This check never certifies production readiness.")

    return 1 if blockers else 0


if __name__ == "__main__":
    sys.exit(main())
