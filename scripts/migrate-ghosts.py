"""One-off: copy ghosts from the old S3 bucket to Supabase Storage. Run it in AWS CloudShell.

  python3 migrate-ghosts.py           check only, changes nothing
  python3 migrate-ghosts.py --apply   copy verified files and repoint their trainers rows

Never deletes anything and never writes to S3. Safe to re-run: finished rows are skipped.
Rows that can't be migrated are left alone and listed in ghost-problems.csv.
"""
import csv, getpass, hashlib, json, os, re, sys, urllib.error, urllib.parse, urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import boto3
from botocore.config import Config

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://relkxagtgkjrgdihpvkm.supabase.co")
S3_BUCKET = "pitkit-ghosts"
MAX_BYTES = 20971520  # must match file_size_limit in supabase-storage.sql
WORKERS = 8
OLD_KEY = re.compile(r"trainers/([0-9a-f-]{36})/([0-9a-f]{64})\.trn")

apply = sys.argv[1:] == ["--apply"]
if sys.argv[1:] and not apply:
    sys.exit(__doc__)
secret = os.environ.get("SUPABASE_SECRET") or getpass.getpass("Supabase service_role/secret key (hidden): ").strip()
s3 = boto3.client("s3", region_name="us-east-2", config=Config(max_pool_connections=WORKERS))


def call(method, path, body=None, headers=None):
    req = urllib.request.Request(SUPABASE_URL + path, data=body, method=method, headers={
        "apikey": secret, "Authorization": "Bearer " + secret, "User-Agent": "migrate-ghosts", **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as res:
        return res.read()


def fetch_rows():
    rows, last = [], 0
    while True:
        query = urllib.parse.urlencode({"select": "id,user_id,file_hash,file_key", "file_key": "like.trainers/*",
                                        "id": f"gt.{last}", "order": "id", "limit": 1000})
        page = json.loads(call("GET", "/rest/v1/trainers?" + query))
        if not page:
            return rows
        rows += page
        last = page[-1]["id"]


def upload(key, data):
    try:
        call("POST", "/storage/v1/object/ghosts/" + key, data,
             {"Content-Type": "application/octet-stream", "x-upsert": "false"})
    except urllib.error.HTTPError as err:
        detail = err.read().decode(errors="replace")
        if "already exists" not in detail:
            raise RuntimeError(f"upload failed: {err.code} {detail[:200]}")
        # Left by an earlier run or by the player's updated app: only accept it if the content is right
        existing = call("GET", "/storage/v1/object/public/ghosts/" + key)
        if hashlib.sha256(existing).digest() != hashlib.sha256(data).digest():
            raise RuntimeError("a different file already exists in Supabase")


def migrate(row):
    key = row["file_key"]
    match = OLD_KEY.fullmatch(key)
    if not match or match[2] != row["file_hash"] or row["user_id"] not in (None, match[1]):
        return "row and key don't match"
    if key not in objects:
        return "missing from S3"
    if objects[key]["Size"] > MAX_BYTES:
        return "over size limit"
    try:
        data = s3.get_object(Bucket=S3_BUCKET, Key=key)["Body"].read()
        if hashlib.sha256(data).hexdigest() != match[2]:
            return "content doesn't match hash"
        if apply:
            new_key = f"{match[1]}/{match[2]}.trn"
            upload(new_key, data)
            query = urllib.parse.urlencode({"id": f"eq.{row['id']}", "file_key": "eq." + key, "select": "id"})
            changed = json.loads(call("PATCH", "/rest/v1/trainers?" + query, json.dumps({"file_key": new_key}).encode(),
                                      {"Content-Type": "application/json", "Prefer": "return=representation"}))
            if len(changed) != 1:
                return "error: row was not updated"
        return "ok"
    except Exception as err:
        return f"error: {err}"


objects = {}
for page in s3.get_paginator("list_objects_v2").paginate(Bucket=S3_BUCKET):
    objects.update({o["Key"]: o for o in page.get("Contents", [])})
print(f"S3: {len(objects)} files, {sum(o['Size'] for o in objects.values()) / 1e6:.1f} MB, "
      f"largest {max((o['Size'] for o in objects.values()), default=0) / 1e6:.1f} MB")
if objects:
    dates = [o["LastModified"] for o in objects.values()]
    print(f"S3 uploads: first {min(dates)}, last {max(dates)}")
rows = fetch_rows()
print(f"Database: {len(rows)} old entries")
print(f"S3 files with no old entry: {len(objects.keys() - {r['file_key'] for r in rows})}")

results = []
with ThreadPoolExecutor(WORKERS) as pool:
    for n, result in enumerate(pool.map(migrate, rows), 1):
        results.append(result)
        if n % 500 == 0:
            print(f"  {n}/{len(rows)}", flush=True)

print("\nMIGRATED" if apply else "\nCHECK ONLY, nothing changed")
for reason, count in Counter(r.split(":")[0] for r in results).most_common():
    print(f"  {count:6}  {reason}")
with open("ghost-problems.csv", "w", newline="") as f:
    out = csv.writer(f)
    out.writerow(["id", "user_id", "file_key", "problem"])
    out.writerows([r["id"], r["user_id"], r["file_key"], p] for r, p in zip(rows, results) if p != "ok")
