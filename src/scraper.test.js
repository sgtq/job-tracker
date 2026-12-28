const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const axios = require("axios");
const { runScraper } = require("./scraper");

const ACME = { company: "Acme", type: "html", url: "https://acme.test/jobs", jobSelector: "a.job" };
const GLOBEX = { company: "Globex", type: "html", url: "https://globex.test/jobs", jobSelector: "a.job" };

let tempDir;
let dataPath;
let pages;

/**
 * Builds a careers page.
 * @param {Record<string, string>} jobs Job titles by link.
 * @returns {string}
 */
function jobPage(jobs) {
    return Object.entries(jobs)
        .map(([link, title]) => `<a class="job" href="${link}">${title}</a>`)
        .join("");
}

/**
 * Builds a job as jobs.json stores it.
 * @returns {object}
 */
function savedJob(company, title, link) {
    return { company, title, link, date_found: "2020-01-01", is_new: true };
}

/** @returns {void} */
function saveJobs(jobs) {
    fs.writeFileSync(dataPath, JSON.stringify(jobs), "utf-8");
}

/** @returns {object[]} */
function readJobs() {
    return JSON.parse(fs.readFileSync(dataPath, "utf-8"));
}

beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "job-tracker-"));
    dataPath = path.join(tempDir, "jobs.json");
    pages = {};

    // Both methods are replaced for every test, so none can reach a real site.
    mock.method(axios, "get", async (url) => {
        if (!(url in pages)) throw new Error(`No fake page for ${url}`);
        return { data: pages[url] };
    });
    mock.method(axios, "post", async (url) => {
        throw new Error(`No fake response for ${url}`);
    });
    for (const method of ["log", "warn", "error"]) mock.method(console, method, () => {});
});

afterEach(() => {
    mock.restoreAll();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test("loading the scraper does not start a scrape", () => {
    // A separate process with an unusable target, so a scrape would print an error instead of calling a site.
    const { status, stdout, stderr } = spawnSync(process.execPath, ["-e", 'require("./scraper")'], {
        cwd: __dirname,
        encoding: "utf-8",
        env: { ...process.env, CUSTOM_TARGETS: '[{"company":"Acme","type":"none"}]' },
    });

    assert.equal(status, 0);
    assert.equal(stdout, "");
    assert.equal(stderr, "");
});

test("adds only the jobs that are not saved yet, in front of the saved ones", async () => {
    saveJobs([savedJob("Acme", "PHP Developer", "https://acme.test/jobs/1")]);
    pages[ACME.url] = jobPage({ "/jobs/1": "PHP Developer", "/jobs/2": "Node Developer" });

    await runScraper({ targets: [ACME], dataPath });

    const [added, known, ...others] = readJobs();
    assert.deepEqual(others, []);
    assert.equal(added.link, "https://acme.test/jobs/2");
    assert.equal(added.is_new, true);
    assert.match(added.date_found, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(known, {
        ...savedJob("Acme", "PHP Developer", "https://acme.test/jobs/1"),
        is_new: false,
    });
});

test("adds a job once when the page lists it twice", async () => {
    const page = jobPage({ "/jobs/1": "PHP Developer" });
    pages[ACME.url] = page + page;

    await runScraper({ targets: [ACME], dataPath });

    assert.equal(readJobs().length, 1);
});

test("leaves the file alone when every job is already saved", async () => {
    saveJobs([savedJob("Acme", "PHP Developer", "https://acme.test/jobs/1")]);
    const before = fs.readFileSync(dataPath, "utf-8");
    pages[ACME.url] = jobPage({ "/jobs/1": "PHP Developer" });

    await runScraper({ targets: [ACME], dataPath });

    assert.equal(fs.readFileSync(dataPath, "utf-8"), before);
});

test("keeps only titles with a keyword, in upper or lower case", async () => {
    pages[ACME.url] = jobPage({
        "/jobs/1": "SENIOR ACCOUNTANT",
        "/jobs/2": "web developer",
        "/jobs/3": "Truck Driver",
    });

    await runScraper({ targets: [ACME], dataPath });

    assert.deepEqual(
        readJobs().map((job) => job.title),
        ["SENIOR ACCOUNTANT", "web developer"],
    );
});

test("saves nothing when no title has a keyword", async () => {
    pages[ACME.url] = jobPage({ "/jobs/1": "Truck Driver" });

    await runScraper({ targets: [ACME], dataPath });

    assert.equal(fs.existsSync(dataPath), false);
});

test("one failing target does not stop the others or lose its saved jobs", async () => {
    const acmeJob = savedJob("Acme", "PHP Developer", "https://acme.test/jobs/1");
    saveJobs([acmeJob]);
    // Acme has no fake page, so its request fails.
    pages[GLOBEX.url] = jobPage({ "/jobs/9": "Node Developer" });

    await runScraper({ targets: [ACME, GLOBEX], dataPath });

    assert.deepEqual(
        readJobs().map((job) => job.link),
        ["https://globex.test/jobs/9", acmeJob.link],
    );
    assert.ok(console.error.mock.calls.some((call) => call.arguments[0].includes("Error scraping Acme")));
});

test("a target with an unknown type does not stop the others", async () => {
    pages[GLOBEX.url] = jobPage({ "/jobs/9": "Node Developer" });

    await runScraper({ targets: [{ company: "Acme", type: "none" }, GLOBEX], dataPath });

    assert.equal(readJobs().length, 1);
});
