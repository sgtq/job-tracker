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
 * By default every link is checked and its whole text is the title. A target can narrow this with two CSS selectors:
 * `jobSelector` for the job links, and `titleSelector` for the title inside each link.
 * @returns {Promise<void>}
 */
async function scrapeHtmlSite(target, existingLinks, newJobsFound) {
    const headers = {
        "User-Agent": USER_AGENT,
    };

    const res = await axios.get(target.url, { headers, timeout: 15000 });
    const $ = cheerio.load(res.data);

    const links = $(target.jobSelector || "a");
    // Otherwise a site redesign would look the same as having no new jobs.
    if (target.jobSelector && links.length === 0) {
        console.warn(`No links match jobSelector "${target.jobSelector}" for ${target.company}`);
    }

    links.each((_, element) => {
        const a = $(element);
        const titleElement = target.titleSelector ? a.find(target.titleSelector).first() : a;
        const title = titleElement.text().replace(/\s+/g, " ").trim();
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
 * Builds the address that Workday job paths go after, from a jobs API URL shaped like
 * https://<host>/wday/cxs/<tenant>/<site>/jobs. Without the site name, Workday answers job links with "not found".
 * @returns {string} For example "https://gdt.wd1.myworkdayjobs.com/GDT_Careers".
 */
function workdaySiteUrl(apiUrl) {
    const { origin, pathname } = new URL(apiUrl);
    const match = pathname.match(/^\/wday\/cxs\/[^/]+\/([^/]+)\/jobs\/?$/);
    if (!match) throw new Error(`Workday apiUrl must end in /wday/cxs/<tenant>/<site>/jobs: ${apiUrl}`);
    return `${origin}/${match[1]}`;
}

/**
 * Adds the site name to saved Workday links that lack it. The scraper knows jobs by their link, so fixing the saved
 * links keeps their date_found and stops the same jobs from being added again.
 * When several Workday targets share an origin, an old link could belong to any of them, so it is left alone.
 * @returns {{ jobs: object[], fixed: number, removed: number }} The jobs with fixed links and no duplicate links,
 *     how many links were fixed, and how many duplicates were dropped.
 */
function fixWorkdayLinks(jobs, targets) {
    const siteUrlsByOrigin = new Map();
    for (const target of targets) {
        if (target.type !== "workday") continue;
        let siteUrl;
        try {
            siteUrl = workdaySiteUrl(target.apiUrl);
        } catch {
            continue; // scrapeWorkdaySite reports the bad apiUrl.
        }
        const { origin } = new URL(siteUrl);
        if (!siteUrlsByOrigin.has(origin)) siteUrlsByOrigin.set(origin, new Set());
        siteUrlsByOrigin.get(origin).add(siteUrl);
    }

    let fixed = 0;
    const skippedOrigins = new Set();
    const fixedJobs = jobs.map((job) => {
        if (typeof job.link !== "string") return job;
        for (const [origin, siteUrls] of siteUrlsByOrigin) {
            if (!job.link.startsWith(`${origin}/job/`)) continue;
            if (siteUrls.size > 1) {
                skippedOrigins.add(origin);
                return job;
            }
            fixed++;
            return { ...job, link: `${[...siteUrls][0]}${job.link.slice(origin.length)}` };
        }
        return job;
    });

    for (const origin of skippedOrigins) {
        console.warn(`Left old Workday links from ${origin} as they are: several targets use that origin.`);
    }

    // Keeps the earliest date_found when two jobs end up with the same link.
    const keptByLink = new Map();
    for (const job of fixedJobs) {
        if (typeof job.link !== "string") continue;
        const kept = keptByLink.get(job.link);
        if (!kept || (job.date_found || "9999") < (kept.date_found || "9999")) keptByLink.set(job.link, job);
    }
    const uniqueJobs = fixedJobs.filter((job) => typeof job.link !== "string" || keptByLink.get(job.link) === job);

    return { jobs: uniqueJobs, fixed, removed: fixedJobs.length - uniqueJobs.length };
}

/**
 * Reads the first page of a Workday jobs API.
 * @returns {Promise<void>}
 */
async function scrapeWorkdaySite(target, existingLinks, newJobsFound) {
    // Before the request, so a bad apiUrl fails without calling the site.
    const siteUrl = workdaySiteUrl(target.apiUrl);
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

    for (const job of jobPostings) {
        if (typeof job.title !== "string" || typeof job.externalPath !== "string") continue;
        if (!job.externalPath.startsWith("/")) continue;
        addJobIfNew(target, job.title, `${siteUrl}${job.externalPath}`, existingLinks, newJobsFound);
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
 * Fixes saved Workday links, scrapes every target, and saves the new jobs in front of the saved ones.
 * @returns {Promise<void>}
 */
async function runScraper() {
    const targets = getTargets();
    const { jobs: existingJobs, fixed, removed } = fixWorkdayLinks(loadExistingJobs(), targets);
    if (fixed > 0 || removed > 0) {
        console.log(`Fixed ${fixed} saved Workday links and removed ${removed} duplicate jobs.`);
    }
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
        console.log(`Success: Added ${newJobsFound.length} new jobs.`);
    } else {
        console.log("No new jobs found across targets.");
    }

    if (newJobsFound.length > 0 || fixed > 0 || removed > 0) {
        const updatedJobs = [...newJobsFound, ...existingJobs];
        fs.mkdirSync(path.dirname(resolvedDataPath), { recursive: true });
        fs.writeFileSync(resolvedDataPath, JSON.stringify(updatedJobs, null, 2), "utf-8");
    }
}

// Only scrapes when run as a script, so the helpers can be loaded on their own.
if (require.main === module) runScraper();

module.exports = { workdaySiteUrl, fixWorkdayLinks };
