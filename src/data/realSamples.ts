// The one-click samples on the Review page. Three are real public contracts from the
// repository (their text is loaded from public/repository/texts when clicked). A sample with
// `pdf` is a file in public/ and is read exactly like an upload, so its tables are seen too.

export type RealSample = {
  id: string; // repository id, or DEMO-nnnn for a sample with its own PDF
  name: string;
  nameBn: string;
  type: string;
  typeBn: string;
  badge: string;
  source: string; // where the contract was filed
  url: string; // dataset page, or the PDF itself
  pdf?: string; // path under public/
};

export const REAL_SAMPLES: RealSample[] = [
  {
    id: "DEMO-0001",
    name: "Software Development & Cloud Services Agreement — Nodi Cloud / Shapla Retail",
    nameBn: "সফটওয়্যার ডেভেলপমেন্ট ও ক্লাউড সেবা চুক্তি — Nodi Cloud / Shapla Retail",
    type: "Fictional PDF · payment milestones · Bangladesh law",
    typeBn: "কাল্পনিক PDF · পেমেন্ট মাইলস্টোন · বাংলাদেশের আইন",
    badge: "DEMO · PDF",
    source: "Fictional sample written for demonstration; the companies are invented",
    url: "/samples/nodi-shapla.pdf",
    pdf: "/samples/nodi-shapla.pdf",
  },
  {
    id: "DEMO-0002",
    name: "Learning Platform Agreement — Jhinuk Soft / Kashphul Learning",
    nameBn: "লার্নিং প্ল্যাটফর্ম চুক্তি — Jhinuk Soft / Kashphul Learning",
    type: "Fictional PDF · lower risk for the buyer · Bangladesh law",
    typeBn: "কাল্পনিক PDF · ক্রেতার জন্য তুলনামূলক কম ঝুঁকি · বাংলাদেশের আইন",
    badge: "DEMO · PDF",
    source: "Fictional sample written for demonstration; the companies, people and signatures are invented",
    url: "/samples/jhinuk-kashphul.pdf",
    pdf: "/samples/jhinuk-kashphul.pdf",
  },
  {
    id: "CUAD-0242",
    name: "ASP & Outsourcing Agreement — E.piphany / High Speed Net Solutions",
    nameBn: "ASP ও আউটসোর্সিং চুক্তি — E.piphany / High Speed Net Solutions",
    type: "Hosted software (ASP / SaaS) order form · California law",
    typeBn: "হোস্টেড সফটওয়্যার (ASP / SaaS) অর্ডার ফর্ম · ক্যালিফোর্নিয়া আইন",
    badge: "EDGAR · CUAD",
    source: "SEC filing by OASYSMOBILE, Inc. (Exhibit 10.17, 2001), from CUAD v1",
    url: "https://www.atticusprojectai.org/cuad",
  },
  {
    id: "CUAD-0501",
    name: "Development Agreement — Cargill / BioAmber",
    nameBn: "ডেভেলপমেন্ট চুক্তি — Cargill / BioAmber",
    type: "Fees and milestones · Minnesota law",
    typeBn: "ফি ও মাইলস্টোন · মিনেসোটা আইন",
    badge: "EDGAR · CUAD",
    source: "SEC filing by BioAmber Inc. (Exhibit 10.34, 2013), from CUAD v1",
    url: "https://www.atticusprojectai.org/cuad",
  },
  {
    id: "MAUD-0055",
    name: "Merger Agreement — Five Prime Therapeutics acquired by Amgen",
    nameBn: "একীভূতকরণ চুক্তি — Five Prime Therapeutics, Amgen কর্তৃক অধিগ্রহণ",
    type: "Public-company merger (2021) · termination fee",
    typeBn: "পাবলিক কোম্পানি একীভূতকরণ (২০২১) · টার্মিনেশন ফি",
    badge: "EDGAR · MAUD",
    source: "Merger agreement filed with the SEC (2021), from MAUD",
    url: "https://github.com/TheAtticusProject/maud",
  },
];
