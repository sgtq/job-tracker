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
const INITECH = {
    company: "Initech",
    type: "successfactors",
    url: "https://initech.test/search/?q=&locationsearch=Mexico",
};
const INITECH_MORE_JOBS = "https://initech.test/tile-search-results/?q=&locationsearch=Mexico&startrow=";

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
 * Builds a page of SuccessFactors job tiles, with each link repeated as the real site does.
 * @param {Record<string, string>} jobs Job titles by link.
 * @param {number} [total] The job total, which only the search page has.
 * @returns {string}
 */
function tilePage(jobs, total) {
    const tiles = Object.entries(jobs).map(([link, title]) => {
        const a = `<a class="jobTitle-link" href="${link}">\n ${title}\n</a>`;
        return `<li class="job-tile">${a}${a}${a}</li>`;
    });
    const script = total === undefined ? "" : `<script>x({ jobRecordsFound: parseInt("${total}") });</script>`;
    return `<a href="/search/">Search jobs</a><ul>${tiles.join("")}</ul>${script}`;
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

test("reads every page of a SuccessFactors site and adds each job once", async () => {
    pages[INITECH.url] = tilePage({ "/job/A/1/": "PHP Developer", "/job/B/2/": "Truck Driver" }, 3);
    pages[`${INITECH_MORE_JOBS}2`] = tilePage({ "/job/C-%28AWS%29/3/": "Node Developer" });

    await runScraper({ targets: [INITECH], dataPath });

    assert.deepEqual(
        readJobs().map(({ title, link }) => [title, link]),
        [
            ["PHP Developer", "https://initech.test/job/A/1/"],
            ["Node Developer", "https://initech.test/job/C-%28AWS%29/3/"],
        ],
    );
    // It stops at the total, without asking for an empty page.
    assert.equal(axios.get.mock.callCount(), 2);
    // Globant's site refuses scripts that say they are a browser.
    for (const { arguments: [, options] } of axios.get.mock.calls) {
        assert.equal(options.headers?.["User-Agent"], undefined);
    }
});

test("removes a closed SuccessFactors job when the list is complete", async () => {
    saveJobs([
        savedJob("Initech", "PHP Developer", "https://initech.test/job/A/1/"),
        savedJob("Initech", "Old Developer", "https://old.initech.test/job/9"),
    ]);
    pages[INITECH.url] = tilePage({ "/job/A/1/": "PHP Developer" }, 1);

    await runScraper({ targets: [INITECH], dataPath });

    assert.deepEqual(
        readJobs().map((job) => job.link),
        ["https://initech.test/job/A/1/"],
    );
});

// Each case adds job 1 and must keep the saved job 9, because the list may be missing jobs.
const firstJob = { "/job/A/1/": "PHP Developer" };
const incompleteLists = {
    "a later page is empty": { first: tilePage(firstJob, 2), second: tilePage({}) },
    "a later page repeats the first": { first: tilePage(firstJob, 2), second: tilePage(firstJob) },
    "a later page fails": { first: tilePage(firstJob, 2) },
    "the total is missing": { first: tilePage(firstJob), second: tilePage({}) },
};
for (const [reason, { first, second }] of Object.entries(incompleteLists)) {
    test(`keeps saved SuccessFactors jobs when ${reason}`, async () => {
        saveJobs([savedJob("Initech", "Node Developer", "https://initech.test/job/Z/9/")]);
        pages[INITECH.url] = first;
        if (second !== undefined) pages[`${INITECH_MORE_JOBS}1`] = second;

        await runScraper({ targets: [INITECH], dataPath });

        assert.deepEqual(
            readJobs().map((job) => job.link),
            ["https://initech.test/job/A/1/", "https://initech.test/job/Z/9/"],
        );
    });
}

test("keeps saved SuccessFactors jobs when the site lists none", async () => {
    saveJobs([savedJob("Initech", "Node Developer", "https://initech.test/job/Z/9/")]);
    const before = fs.readFileSync(dataPath, "utf-8");
    pages[INITECH.url] = tilePage({}, 0);

    await runScraper({ targets: [INITECH], dataPath });

    assert.equal(fs.readFileSync(dataPath, "utf-8"), before);
});

test("skips SuccessFactors tiles without a title or a job link", async () => {
    pages[INITECH.url] = tilePage(
        { "/job/A/1/": " ", "javascript:alert(1)": "PHP Developer", "/job/C/3/": "Node Developer" },
        3,
    );

    await runScraper({ targets: [INITECH], dataPath });

    assert.deepEqual(
        readJobs().map((job) => job.link),
        ["https://initech.test/job/C/3/"],
    );
});
