const { existsSync, readFileSync } = require("node:fs");
const https = require("node:https");
const path = require("node:path");

const root = process.cwd();

function readOptional(filePath) {
  const absolutePath = path.join(root, filePath);
  return existsSync(absolutePath) ? readFileSync(absolutePath, "utf8").trim() : "";
}

function requestJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const request = https.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(payload),
        ...headers,
      },
    }, (response) => {
      let data = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        data += chunk;
      });
      response.on("end", () => {
        resolve({
          status: response.statusCode || 0,
          body: data,
        });
      });
    });

    request.on("error", reject);
    request.write(payload);
    request.end();
  });
}

async function main() {
  const projectRef = process.env.SUPABASE_PROJECT_REF || readOptional("supabase/.temp/project-ref");
  if (!projectRef) {
    throw new Error("No Supabase project ref found. Set SUPABASE_PROJECT_REF or run `supabase link`.");
  }

  const slugs = ["admin-generate-curated-synthetic-users"];
  for (const slug of slugs) {
    const functionUrl = `https://${projectRef}.supabase.co/functions/v1/${slug}`;
    const unauth = await requestJson(functionUrl, { count: 1 });

    if (![401, 403, 410].includes(unauth.status)) {
      throw new Error(`Expected ${slug} unauthenticated request to be blocked or disabled, got ${unauth.status}: ${unauth.body}`);
    }
  }

  const adminToken = String(process.env.SUPABASE_EDGE_ADMIN_TOKEN || "").trim();
  if (!adminToken) {
    console.log("Synthetic Edge Function smoke check passed: anonymous calls are blocked or the synthetic endpoint is disabled.");
    console.log("Admin invocation skipped: set SUPABASE_EDGE_ADMIN_TOKEN to verify the disabled admin path returns 410.");
    return;
  }

  const admin = await requestJson(`https://${projectRef}.supabase.co/functions/v1/admin-generate-curated-synthetic-users`, { count: 1 }, {
    authorization: `Bearer ${adminToken}`,
  });

  if (![410, 403].includes(admin.status)) {
    throw new Error(`Unexpected admin-path status ${admin.status}: ${admin.body}`);
  }

  if (admin.status === 403) {
    console.log("Synthetic Edge Function smoke check passed: token is authenticated but not allowed.");
    return;
  }

  console.log("Synthetic Edge Function smoke check passed: synthetic generation is disabled for authenticated admin calls.");
}

main().catch((error) => {
  console.error(`Synthetic Edge Function smoke check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
