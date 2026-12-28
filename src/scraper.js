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

/**
 * Reads the saved jobs.
 * @param {string} dataPath
 * @returns {object[]} Empty when the file is missing or is not valid JSON.
 */
function loadExistingJobs(dataPath) {
    if (fs.existsSync(dataPath)) {
        try {
            return JSON.parse(fs.readFileSync(dataPath, "utf-8"));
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
 * What a company's site lists, used to find saved jobs that have closed.
 * @typedef {object} Listing
 * @property {Set<string>} links Links of all the jobs listed, including those that match no keyword.
 * @property {boolean} complete False when some jobs may be missing, so a job that is not in `links` may still be open.
 */

/**
 * Only for pages whose HTML already has the job links in it. Pages that load jobs with scripts need their own type.
 * By default every link is checked and its whole text is the title. A target can narrow this with two CSS selectors:
 * `jobSelector` for the job links, and `titleSelector` for the title inside each link. `maxJobs` is the most jobs the
 * page can show: a page that full may leave some out.
 * @returns {Promise<Listing>} Never complete without a `jobSelector`, because menu links can't be told from jobs.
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

    const listedLinks = new Set();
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

        listedLinks.add(href);

        // Only the text is matched: a site like career.example.com would put "career" in every link address.
        if (title.length > 4) addJobIfNew(target, title, href, existingLinks, newJobsFound);
    });

    const isFull = Boolean(target.maxJobs) && links.length >= target.maxJobs;
    return { links: listedLinks, complete: Boolean(target.jobSelector) && !isFull };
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

// Workday answers with an error when asked for more than 20 jobs at a time.
const WORKDAY_PAGE_SIZE = 20;

/**
 * Reads every page of a Workday jobs API.
 * @returns {Promise<Listing>}
 */
async function scrapeWorkdaySite(target, existingLinks, newJobsFound) {
    // Before the request, so a bad apiUrl fails without calling the site.
    const siteUrl = workdaySiteUrl(target.apiUrl);
    const headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        Accept: "application/json",
    };

    const listedLinks = new Set();
    let total = 0;
    let offset = 0;
    do {
        const payload = { appliedFacets: {}, limit: WORKDAY_PAGE_SIZE, offset, searchText: "" };
        const { data } = await axios.post(target.apiUrl, payload, { headers, timeout: 15000 });
        // Only the first page is trusted for the total, because some Workday sites send 0 on the others.
        if (offset === 0) total = Number(data.total) || 0;

        const jobPostings = Array.isArray(data.jobPostings) ? data.jobPostings : [];
        if (jobPostings.length === 0) break;

        for (const job of jobPostings) {
            if (typeof job.title !== "string" || typeof job.externalPath !== "string") continue;
            if (!job.externalPath.startsWith("/")) continue;
            const link = `${siteUrl}${job.externalPath}`;
            listedLinks.add(link);
            addJobIfNew(target, job.title, link, existingLinks, newJobsFound);
        }
        offset += WORKDAY_PAGE_SIZE;
    } while (offset < total);

    console.log(`Found ${listedLinks.size} postings from Workday.`);
    return { links: listedLinks, complete: total > 0 && listedLinks.size >= total };
}

/**
 * Reads every page of a SuccessFactors job search. `url` is the search page, which has the first jobs and the total.
 * The rest come from the address that page calls when the visitor asks for more jobs.
 * @returns {Promise<Listing>}
 */
async function scrapeSuccessFactorsSite(target, existingLinks, newJobsFound) {
    const { origin, search } = new URL(target.url);
    const morePagesUrl = new URL(`/tile-search-results/${search}`, origin);

    const listedLinks = new Set();
    let pageUrl = target.url;
    let total = 0;
    let offset = 0;
    do {
        // No USER_AGENT here: Globant's site answers 403 to a script that says it is a browser.
        const { data } = await axios.get(pageUrl, { timeout: 15000 });
        const html = String(data);
        // Only the search page has the total.
        if (offset === 0) total = Number(html.match(/jobRecordsFound: parseInt\("(\d+)"\)/)?.[1]) || 0;

        const $ = cheerio.load(html);
        const tiles = $("li.job-tile");
        const listedBefore = listedLinks.size;
        tiles.each((_, element) => {
            // Each tile repeats its link for phones, tablets, and desktops.
            const a = $(element).find("a.jobTitle-link").first();
            const title = a.text().replace(/\s+/g, " ").trim();
            const href = a.attr("href");
            if (!title || !href?.startsWith("/job/")) return;

            const link = `${origin}${href}`;
            listedLinks.add(link);
            addJobIfNew(target, title, link, existingLinks, newJobsFound);
        });

        // Also stops the loop if the site ignores startrow and keeps sending the same jobs.
        if (listedLinks.size === listedBefore) break;
        offset += tiles.length;
        morePagesUrl.searchParams.set("startrow", offset);
        pageUrl = morePagesUrl.href;
    } while (total === 0 || offset < total);

    if (total === 0) console.warn(`No job total found for ${target.company}, so its closed jobs are kept.`);
    console.log(`Found ${listedLinks.size} postings from SuccessFactors.`);
    return { links: listedLinks, complete: total > 0 && listedLinks.size >= total };
}

/**
 * Drops the saved jobs that their company no longer lists. A company keeps all its jobs unless every one of its targets
 * gave a complete list with at least one job, because an empty list is more likely a broken page than no openings.
 * @param {object[]} jobs The saved jobs.
 * @param {(Listing & { company: string })[]} listings One for each target, also for the ones that failed.
 * @returns {object[]} The jobs to keep. Jobs from companies without a listing are always kept.
 */
function removeClosedJobs(jobs, listings) {
    const listingsByCompany = new Map();
    for (const listing of listings) {
        listingsByCompany.set(listing.company, [...(listingsByCompany.get(listing.company) || []), listing]);
    }

    return jobs.filter((job) => {
        const companyListings = listingsByCompany.get(job.company);
        if (!companyListings) return true;
        if (companyListings.some(({ links, complete }) => !complete || links.size === 0)) return true;
        return companyListings.some(({ links }) => links.has(job.link));
    });
}

/**
 * Reads one target with the scraper for its type.
 * @returns {Promise<Listing>}
 */
async function scrapeTarget(target, existingLinks, newJobsFound) {
    if (target.type === "workday") return scrapeWorkdaySite(target, existingLinks, newJobsFound);
    if (target.type === "successfactors") return scrapeSuccessFactorsSite(target, existingLinks, newJobsFound);
    if (target.type === "html") return scrapeHtmlSite(target, existingLinks, newJobsFound);
    throw new Error(`Unknown scraper type "${target.type}"`);
}

/**
 * Fixes saved Workday links, scrapes every target, removes closed jobs, and saves the new jobs in front of the rest.
 * @param {object} [options]
 * @param {object[]} [options.targets] The sites to scrape.
 * @param {string} [options.dataPath] The file that holds the saved jobs.
 * @returns {Promise<void>}
 */
async function runScraper({ targets = getTargets(), dataPath = resolvedDataPath } = {}) {
    const { jobs: existingJobs, fixed, removed } = fixWorkdayLinks(loadExistingJobs(dataPath), targets);
    if (fixed > 0 || removed > 0) {
        console.log(`Fixed ${fixed} saved Workday links and removed ${removed} duplicate jobs.`);
    }
    const existingLinks = new Set(existingJobs.map((job) => job.link));
    const newJobsFound = [];
    const listings = [];

    for (const target of targets) {
        let listing = { links: new Set(), complete: false };
        try {
            console.log(`Processing ${target.company} (${target.type})...`);
            listing = await scrapeTarget(target, existingLinks, newJobsFound);
        } catch (e) {
            console.error(`Error scraping ${target.company}: ${e.message}`);
        }
        listings.push({ company: target.company, ...listing });
    }

    const openJobs = removeClosedJobs(existingJobs, listings);
    const closed = existingJobs.length - openJobs.length;
    if (closed > 0) console.log(`Removed ${closed} saved jobs that are no longer listed.`);

    if (newJobsFound.length > 0) {
        openJobs.forEach((job) => (job.is_new = false));
        console.log(`Success: Added ${newJobsFound.length} new jobs.`);
    } else {
        console.log("No new jobs found across targets.");
    }

    if (newJobsFound.length > 0 || fixed > 0 || removed > 0 || closed > 0) {
        const updatedJobs = [...newJobsFound, ...openJobs];
        fs.mkdirSync(path.dirname(dataPath), { recursive: true });
        fs.writeFileSync(dataPath, JSON.stringify(updatedJobs, null, 2), "utf-8");
    }
}

// Only scrapes when run as a script, so the helpers can be loaded on their own.
if (require.main === module) runScraper();

module.exports = { runScraper, workdaySiteUrl, fixWorkdayLinks, removeClosedJobs };
