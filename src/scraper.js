// src/scraper.js
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const cheerio = require("cheerio");
const { targetUrls: defaultTargets, keywords, dataFile } = require("./config");

const resolvedDataPath = path.resolve(process.cwd(), dataFile);

// A browser User-Agent, because some career sites refuse requests from scripts.
const USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function getTargets() {
    if (process.env.CUSTOM_TARGETS) {
        try {
            const parsed = JSON.parse(process.env.CUSTOM_TARGETS);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (e) {
            console.warn("Invalid CUSTOM_TARGETS env var, falling back to src/config.js");
        }
    }
    return defaultTargets;
}

function loadExistingJobs() {
    if (fs.existsSync(resolvedDataPath)) {
        try {
            return JSON.parse(fs.readFileSync(resolvedDataPath, "utf-8"));
        } catch (e) {
            console.error("Error parsing existing jobs.json, starting fresh:", e.message);
        }
    }
    return [];
}

/**
 * Adds a job to the new jobs when its title has a keyword and its link is not saved yet.
 * @returns {void}
 */
function addJobIfNew(target, title, link, existingLinks, newJobsFound) {
    const lowerTitle = title.toLowerCase();
    if (!keywords.some((k) => lowerTitle.includes(k)) || existingLinks.has(link)) return;

    existingLinks.add(link);
    newJobsFound.push({
        company: target.company,
        title,
        link,
        date_found: new Date().toISOString().split("T")[0],
        is_new: true,
    });
}

/**
 * Only for pages whose HTML already has the job links in it. Pages that load jobs with scripts need their own type.
 * @returns {Promise<void>}
 */
async function scrapeHtmlSite(target, existingLinks, newJobsFound) {
    const headers = {
        "User-Agent": USER_AGENT,
    };

    const res = await axios.get(target.url, { headers, timeout: 15000 });
    const $ = cheerio.load(res.data);

    $("a").each((_, element) => {
        const a = $(element);
        const title = a.text().replace(/\s+/g, " ").trim();
        let href = a.attr("href");

        if (!href) return;

        if (href.startsWith("/")) {
            const urlObj = new URL(target.url);
            href = `${urlObj.protocol}//${urlObj.host}${href}`;
        }

        // Only the text is matched: a site like career.example.com would put "career" in every link address.
        if (title.length > 4) addJobIfNew(target, title, href, existingLinks, newJobsFound);
    });
}

/**
 * Reads the first page of a Workday jobs API.
 * @returns {Promise<void>}
 */
async function scrapeWorkdaySite(target, existingLinks, newJobsFound) {
    const headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        Accept: "application/json",
    };

    const payload = {
        appliedFacets: {},
        limit: 20,
        offset: 0,
        searchText: "",
    };

    const response = await axios.post(target.apiUrl, payload, { headers, timeout: 15000 });
    const jobPostings = response.data.jobPostings || [];
    console.log(`Found ${jobPostings.length} postings from Workday.`);

    const urlObj = new URL(target.apiUrl);
    const baseUrl = `${urlObj.protocol}//${urlObj.host}`;

    for (const job of jobPostings) {
        addJobIfNew(target, job.title, `${baseUrl}${job.externalPath}`, existingLinks, newJobsFound);
    }
}

// Stops the loop if the API ignores the page number and never returns an empty page.
const GLOBANT_MAX_PAGES = 50;

/**
 * Reads Globant's job API, the one its careers page calls from the browser, until a page comes back empty.
 * Its totalPages field is not trusted, because Globant's own page ignores it too.
 * @returns {Promise<void>}
 */
async function scrapeGlobantSite(target, existingLinks, newJobsFound) {
    const headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        Accept: "application/json",
    };
    const { origin } = new URL(target.apiUrl);
    let jobCount = 0;

    for (let page = 1; page <= GLOBANT_MAX_PAGES; page++) {
        // "deparment" is misspelled in Globant's API too.
        const payload = { page, q: "", country: "", deparment: "" };
        const { data } = await axios.post(target.apiUrl, payload, { headers, timeout: 15000 });
        if (data.error) throw new Error(`Globant API error: ${JSON.stringify(data.error)}`);

        const jobs = Array.isArray(data.jobRequisition) ? data.jobRequisition : [];
        if (jobs.length === 0) break;
        jobCount += jobs.length;

        for (const job of jobs) {
            const title = typeof job.jobTitle === "string" ? job.jobTitle.replace(/\s+/g, " ").trim() : "";
            const id = ["string", "number"].includes(typeof job.jobReqId) ? String(job.jobReqId).trim() : "";
            if (!title || !id) continue;
            // The same address Globant's own pages use to open one job.
            addJobIfNew(target, title, `${origin}/?id=${encodeURIComponent(id)}`, existingLinks, newJobsFound);
        }
    }
    console.log(`Found ${jobCount} postings from Globant.`);
}

/**
 * Scrapes every target and saves the new jobs in front of the saved ones.
 * @returns {Promise<void>}
 */
async function runScraper() {
    const targets = getTargets();
    const existingJobs = loadExistingJobs();
    const existingLinks = new Set(existingJobs.map((job) => job.link));
    const newJobsFound = [];

    for (const target of targets) {
        try {
            console.log(`Processing ${target.company} (${target.type})...`);
            if (target.type === "workday") {
                await scrapeWorkdaySite(target, existingLinks, newJobsFound);
            } else if (target.type === "globant") {
                await scrapeGlobantSite(target, existingLinks, newJobsFound);
            } else if (target.type === "html") {
                await scrapeHtmlSite(target, existingLinks, newJobsFound);
            } else {
                console.warn(`Unknown scraper type "${target.type}" for ${target.company}`);
            }
        } catch (e) {
            console.error(`Error scraping ${target.company}: ${e.message}`);
        }
    }

    if (newJobsFound.length > 0) {
        existingJobs.forEach((job) => (job.is_new = false));
        const updatedJobs = [...newJobsFound, ...existingJobs];

        fs.mkdirSync(path.dirname(resolvedDataPath), { recursive: true });
        fs.writeFileSync(resolvedDataPath, JSON.stringify(updatedJobs, null, 2), "utf-8");
        console.log(`Success: Added ${newJobsFound.length} new jobs.`);
    } else {
        console.log("No new jobs found across targets.");
    }
}

runScraper();
