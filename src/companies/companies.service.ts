import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Company, CompanyDocument } from './schemas/company.schema';
import * as cheerio from 'cheerio';
import axios from 'axios';

@Injectable()
export class CompaniesService {
  constructor(
    @InjectModel(Company.name) private companyModel: Model<CompanyDocument>,
  ) {}

  normalizeDomain(url: string): string {
    try {
      const urlObj = new URL(url);
      let domain = urlObj.hostname.toLowerCase();
      // Remove www. prefix
      if (domain.startsWith('www.')) {
        domain = domain.substring(4);
      }
      return domain;
    } catch (error) {
      // If URL parsing fails, try to extract domain manually
      const match = url.match(/(?:https?:\/\/)?(?:www\.)?([^\/]+)/i);
      return match ? match[1].toLowerCase() : url.toLowerCase();
    }
  }

  async findByDomain(normalizedDomain: string): Promise<CompanyDocument | null> {
    return this.companyModel.findOne({ normalizedDomain }).exec();
  }

  async scrapeCompanyInfo(url: string): Promise<string> {
    try {
      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      const $ = cheerio.load(response.data);
      
      // Remove script and style elements
      $('script, style').remove();
      
      // Get text content
      const text = $('body').text();
      return text.replace(/\s+/g, ' ').trim();
    } catch (error) {
      console.error(`Failed to scrape ${url}:`, error.message);
      return '';
    }
  }

  async createOrUpdate(
    normalizedDomain: string,
    originalUrl: string,
    scrapedText: string,
    parsedInfo?: {
      name?: string;
      summary?: string;
      industry?: string;
      location?: string;
    },
  ): Promise<CompanyDocument> {
    const update: any = {
      normalizedDomain,
      originalUrl,
      rawScrapedText: scrapedText,
    };

    if (parsedInfo) {
      if (parsedInfo.name) update.name = parsedInfo.name;
      if (parsedInfo.summary) update.summary = parsedInfo.summary;
      if (parsedInfo.industry) update.industry = parsedInfo.industry;
      if (parsedInfo.location) update.location = parsedInfo.location;
    }

    return this.companyModel.findOneAndUpdate(
      { normalizedDomain },
      update,
      { upsert: true, new: true },
    ).exec();
  }

  async findById(id: string): Promise<CompanyDocument | null> {
    return this.companyModel.findById(id).exec();
  }
}

