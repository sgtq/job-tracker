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
    ],
    dataFile: "./public/jobs.json",
};
