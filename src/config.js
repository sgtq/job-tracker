// src/config.js
module.exports = {
    // Add your target company career pages here
    targetUrls: [
        {
            company: "GDT",
            type: "workday",
            apiUrl: "https://gdt.wd1.myworkdayjobs.com/wday/cxs/gdt/GDT_Careers/jobs",
        },
        {
            company: "Globant",
            type: "globant",
            apiUrl: "https://career.globant.com/api/sap/job-requisition-v1",
        },
        {
            company: "Luxoft",
            type: "html",
            // The scraper reads one page only, and 60 is the most jobs the site offers per page.
            url: "https://career.luxoft.com/jobs?keyword=&country[]=Mexico&perPage=60",
            jobSelector: "a.jobs__list__job",
            titleSelector: "h2",
            maxJobs: 60,
        },
    ],
    keywords: [
        "engineer",
        "developer",
        "manager",
        "designer",
        "analyst",
        "role",
        "job",
        "career",
        "architect",
        "lead",
        "principal",
        "intern",
        "junior",
        "senior",
        "fullstack",
        "frontend",
        "backend",
        "javascript",
        "php",
        "laravel",
        "cakephp",
        "nodejs",
        "node",
        "expressjs",
    ],
    dataFile: "./public/jobs.json",
};
