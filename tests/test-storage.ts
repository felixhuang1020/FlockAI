export function testS3Endpoint() {
  const endpoint = URL.parse(
    process.env.TEST_S3_ENDPOINT ?? "http://127.0.0.1:59001",
  )
  if (
    endpoint?.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
  ) {
    throw new Error("TEST_S3_ENDPOINT must be a loopback HTTP RustFS endpoint")
  }
  return endpoint.origin
}

export const testS3Credentials = {
  accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "rustfsdev",
  secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "rustfsdevsecret",
}
