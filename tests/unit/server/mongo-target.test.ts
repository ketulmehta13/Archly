import { describe, expect, it } from "vitest";
import { describeStore } from "@/server/db";
import { DEFAULT_MONGO_DB, describeMongo, mongoDbName, mongoHost, uriDbName } from "@/server/db/mongo-target";

const SRV = "mongodb+srv://archly:s3cret@cluster0.abcd.mongodb.net";

describe("MongoDB database selection", () => {
  it("reads the database from the URI path", () => {
    expect(uriDbName(`${SRV}/draftdb?retryWrites=true&w=majority`)).toBe("draftdb");
    expect(uriDbName("mongodb://localhost:27017/archly_dev")).toBe("archly_dev");
    expect(uriDbName(`${SRV}/?retryWrites=true`)).toBeNull();
    expect(uriDbName(SRV)).toBeNull();
  });

  it("uses MONGODB_DB, then the URI path, then the existing draftdb database (never mongoose's 'test')", () => {
    expect(mongoDbName(`${SRV}/fromuri`, { MONGODB_DB: "explicit" })).toBe("explicit");
    expect(mongoDbName(`${SRV}/fromuri`, { MONGODB_DB: "  " })).toBe("fromuri");
    expect(mongoDbName(`${SRV}/?retryWrites=true`)).toBe("draftdb");
    expect(DEFAULT_MONGO_DB).toBe("draftdb");
  });

  it("describes the target without the credentials", () => {
    expect(mongoHost(`${SRV}/draftdb`)).toBe("cluster0.abcd.mongodb.net");
    const line = describeMongo(`${SRV}/?retryWrites=true`);
    expect(line).toBe('MongoDB database "draftdb" on cluster0.abcd.mongodb.net (from default)');
    expect(line).not.toContain("s3cret");
    expect(describeStore({ MONGODB_URI: `${SRV}/draftdb` })).toContain("(from MONGODB_URI path)");
    expect(describeStore({})).toMatch(/^JSON file .*draftdb\.json/);
    expect(describeStore({ ARCHLY_STORE: "memory" })).toMatch(/^in-memory/);
  });
});
