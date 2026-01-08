import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api } from "@shared/routes";
import { z } from "zod";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  
  // === SETTINGS ===
  app.get(api.settings.get.path, async (req, res) => {
    let s = await storage.getSettings();
    if (!s) {
      // Seed default
      s = await storage.updateSettings({ 
        companyName: "Notprofi24.at", 
        address: "Heiligenstädterstraße 152/6, 1190 Wien",
        email: "office@notprofi24.at",
        website: "www.notprofi24.at",
        nextInvoiceNumber: 1
      });
    }
    res.json(s);
  });
  
  app.post(api.settings.update.path, async (req, res) => {
    const s = await storage.updateSettings(req.body);
    res.json(s);
  });

  // === PROPERTY MANAGERS ===
  app.get(api.propertyManagers.list.path, async (req, res) => {
    const list = await storage.getPropertyManagers();
    res.json(list);
  });
  
  app.get(api.propertyManagers.get.path, async (req, res) => {
    const item = await storage.getPropertyManager(Number(req.params.id));
    if (!item) return res.status(404).json({ message: "Not Found" });
    res.json(item);
  });
  
  app.post(api.propertyManagers.create.path, async (req, res) => {
    const item = await storage.createPropertyManager(req.body);
    res.status(201).json(item);
  });

  app.put(api.propertyManagers.update.path, async (req, res) => {
    const item = await storage.updatePropertyManager(Number(req.params.id), req.body);
    res.json(item);
  });
  
  app.delete(api.propertyManagers.delete.path, async (req, res) => {
    await storage.deletePropertyManager(Number(req.params.id));
    res.status(204).send();
  });

  // === COMPANIES ===
  app.get(api.companies.list.path, async (req, res) => {
    const list = await storage.getCompanies();
    res.json(list);
  });

  app.get(api.companies.get.path, async (req, res) => {
    const item = await storage.getCompany(Number(req.params.id));
    if (!item) return res.status(404).json({ message: "Not Found" });
    res.json(item);
  });

  app.post(api.companies.create.path, async (req, res) => {
    const item = await storage.createCompany(req.body);
    res.status(201).json(item);
  });

  app.put(api.companies.update.path, async (req, res) => {
    const item = await storage.updateCompany(Number(req.params.id), req.body);
    res.json(item);
  });

  app.delete(api.companies.delete.path, async (req, res) => {
    await storage.deleteCompany(Number(req.params.id));
    res.status(204).send();
  });

  // === COOPERATIONS ===
  app.get(api.cooperations.list.path, async (req, res) => {
    const list = await storage.getCooperations();
    res.json(list);
  });

  app.post(api.cooperations.toggle.path, async (req, res) => {
    await storage.toggleCooperation(req.body);
    res.json({ success: true });
  });

  // === JOBS ===
  app.get(api.jobs.list.path, async (req, res) => {
    const list = await storage.getJobs();
    res.json(list);
  });

  app.get(api.jobs.get.path, async (req, res) => {
    const item = await storage.getJob(Number(req.params.id));
    if (!item) return res.status(404).json({ message: "Not Found" });
    res.json(item);
  });

  app.post(api.jobs.create.path, async (req, res) => {
    // Generate unique job number: "NP24-timestamp-random" or similar
    const jobNumber = `NP24-${Date.now().toString().slice(-6)}`;
    const item = await storage.createJob({ ...req.body, jobNumber });
    res.status(201).json(item);
  });

  app.put(api.jobs.update.path, async (req, res) => {
    const item = await storage.updateJob(Number(req.params.id), req.body);
    res.json(item);
  });

  // === REPORTS ===
  app.post(api.reports.createOrUpdate.path, async (req, res) => {
    const jobId = Number(req.params.jobId);
    const item = await storage.createOrUpdateJobReport({ ...req.body, jobId });
    res.json(item);
  });

  // === INVOICES ===
  app.get(api.invoices.list.path, async (req, res) => {
    const list = await storage.getInvoices();
    res.json(list);
  });

  app.post(api.invoices.generate.path, async (req, res) => {
    const { monthYear } = req.body; // "2024-01"
    
    // 1. Get all jobs for this month
    const allJobs = await storage.getJobsForMonth(monthYear);
    const openJobs = allJobs.filter(j => !j.invoiceId && j.status === 'done');
    
    // 2. Group by company
    const jobsByCompany: Record<number, typeof openJobs> = {};
    for (const job of openJobs) {
      if (!job.companyId) continue;
      if (!jobsByCompany[job.companyId]) jobsByCompany[job.companyId] = [];
      jobsByCompany[job.companyId].push(job);
    }
    
    // 3. Create invoice for each company
    const generatedInvoices = [];
    for (const [companyIdStr, companyJobs] of Object.entries(jobsByCompany)) {
      const companyId = Number(companyIdStr);
      const totalAmount = companyJobs.reduce((sum, j) => sum + Number(j.referralFee || 0), 0);
      
      if (totalAmount === 0) continue;

      const settings = await storage.getSettings();
      const nextNum = settings?.nextInvoiceNumber || 1;
      const invoiceNumber = `RE-${monthYear.replace('-', '')}-${String(nextNum).padStart(4, '0')}`;
      
      // Update settings for next invoice number
      if (settings) {
        await storage.updateSettings({ ...settings, nextInvoiceNumber: nextNum + 1 });
      }

      const invoice = await storage.createInvoice({
        monthYear,
        companyId,
        totalAmount: totalAmount.toString(),
        invoiceNumber,
        date: new Date(),
        status: 'created'
      });

      // Link jobs
      for (const job of companyJobs) {
        await storage.linkJobToInvoice(job.id, invoice.id);
      }
      
      generatedInvoices.push(invoice);
    }

    res.status(201).json(generatedInvoices);
  });
  
  app.patch(api.invoices.markPaid.path, async (req, res) => {
    const { paidAt } = req.body;
    const item = await storage.updateInvoiceStatus(Number(req.params.id), 'paid', new Date(paidAt));
    res.json(item);
  });

  // === SEED DATA ===
  await seedData();

  return httpServer;
}

async function seedData() {
  const pms = await storage.getPropertyManagers();
  if (pms.length === 0) {
    const pm1 = await storage.createPropertyManager({ name: "HV Müller", address: "Hauptstr 1, Wien", email: "mueller@hv.at", phone: "0123456" });
    const pm2 = await storage.createPropertyManager({ name: "ImmoWest", address: "Westbahnstr 5, Wien", email: "office@immowest.at", phone: "0987654" });
    
    const c1 = await storage.createCompany({ name: "RohrMax", address: "Gasgasse 10", tags: ["Installateur"], email: "info@rohrmax.at" });
    const c2 = await storage.createCompany({ name: "Elektro Blitz", address: "Stromstr 2", tags: ["Elektriker"], email: "blitz@elektro.at" });

    // Link
    await storage.toggleCooperation({ companyId: c1.id, propertyManagerId: pm1.id });
    await storage.toggleCooperation({ companyId: c2.id, propertyManagerId: pm2.id });
    
    // Job
    await storage.createJob({ 
      jobNumber: "NP24-TEST-001", 
      propertyManagerId: pm1.id, 
      companyId: c1.id, 
      locationAddress: "Testgasse 5, Top 10", 
      trade: "Installateur", 
      status: "done", 
      referralFee: "50"
    });
  }
}
