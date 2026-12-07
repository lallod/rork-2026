"""Parse the pinned AndroidX version catalog with Python's standard TOML parser."""
import base64
import hashlib
import json
from pathlib import Path
import tomllib

folder = Path(__file__).resolve().parent
root = folder.parents[2]
requests = json.loads((folder / "requests.json").read_text(encoding="utf-8"))
record = next(row for row in requests["requests"] if row["url"].endswith("/gradle/libs.versions.toml?format=TEXT"))
encoded = (root / record["file"]).read_bytes()
assert hashlib.sha256(encoded).hexdigest() == record["sha256"]
source = base64.b64decode(encoded, validate=True)
catalog = tomllib.loads(source.decode("utf-8"))
library = catalog["libraries"]["protobufLite"]
assert library["module"] == "com.google.protobuf:protobuf-javalite"
version_key = library["version"]["ref"]
result = {
    "source": record,
    "decodedSha256": hashlib.sha256(source).hexdigest(),
    "parser": "Python 3.12 stdlib tomllib",
    "library": library,
    "versionKey": version_key,
    "version": catalog["versions"][version_key],
}
(folder / "androidx-catalog-binding.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"module": library["module"], "version": result["version"]}))
