import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as mammoth from 'mammoth';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { exec } from 'child_process';
import { promisify } from 'util';
import { DocxService } from '../docx/docx.service';

@Injectable()
export class FilesService {
  private readonly uploadDir: string;
  private readonly generatedDir: string;

  constructor(
    private configService: ConfigService,
    private readonly docxService: DocxService,
  ) {
    this.uploadDir = this.configService.get('UPLOAD_DIR') || './uploads';
    this.generatedDir = this.configService.get('GENERATED_DIR') || './generated';
    this.ensureDirectories();
  }

  private async ensureDirectories() {
    await fs.mkdir(this.uploadDir, { recursive: true });
    await fs.mkdir(this.generatedDir, { recursive: true });
  }

  async saveFile(file: Express.Multer.File, userId: string): Promise<string> {
    if (!file.mimetype.includes('wordprocessingml')) {
      throw new BadRequestException('Only .docx files are allowed');
    }

    const filename = `${userId}-${Date.now()}-${file.originalname}`;
    const filepath = path.join(this.uploadDir, filename);

    await fs.writeFile(filepath, file.buffer);
    return `/uploads/${filename}`;
  }

  async parseDocxToText(filePath: string): Promise<string> {
    try {
      const fullPath = path.join(process.cwd(), filePath);
      const buffer = await fs.readFile(fullPath);
      const result = await mammoth.extractRawText({ buffer });
      return result.value;
    } catch (error) {
      throw new BadRequestException(`Failed to parse .docx file: ${error.message}`);
    }
  }

  async generateDocxFromTemplate(
    templatePath: string,
    data: Record<string, any>,
  ): Promise<string> {
    try {
      const fullTemplatePath = path.join(process.cwd(), templatePath);
      const templateBuffer = await fs.readFile(fullTemplatePath);
      
      // ---- 1. Render template ----
      const zip = new PizZip(templateBuffer);
      const doc = new Docxtemplater(zip, {
        paragraphLoop: true,
        linebreaks: true,
        delimiters: { start: '[[', end: ']]' },
      });

      doc.render(data);

      const renderedBuffer = doc.getZip().generate({
        type: 'nodebuffer',
        compression: 'DEFLATE',
      });

      // ---- 2. Write temp DOCX ----
      const tempFilename = `temp-${Date.now()}.docx`;
      const tempFilepath = path.join(this.generatedDir, tempFilename);
      await fs.writeFile(tempFilepath, renderedBuffer);

      // ---- 3. Apply resume formatting rules ----
      const finalFilename = `generated-${Date.now()}.docx`;
      const finalFilepath = path.join(this.generatedDir, finalFilename);

      await this.docxService.boldNumbersInResume(
        tempFilepath,
        finalFilepath,
      );

      // ---- 4. Cleanup temp file ----
      await fs.unlink(tempFilepath).catch(() => {
        // ignore cleanup errors
      });

      return `/generated/${finalFilename}`;
    } catch (error) {
      if (error.properties && error.properties.errors instanceof Array) {
        const errorMessages = error.properties.errors
          .map((e: any) => e.properties.explanation)
          .join(', ');
        throw new BadRequestException(`Template error: ${errorMessages}`);
      }
      throw new BadRequestException(`Failed to generate .docx: ${error.message}`);
    }
  }

  async getFileBuffer(filePath: string): Promise<Buffer> {
    try {
      const fullPath = path.join(process.cwd(), filePath);
      const buffer = await fs.readFile(fullPath);
      return buffer;
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        throw new BadRequestException(`File not found: ${filePath}`);
      }
      throw new BadRequestException(`Failed to read file: ${error.message}`);
    }
  }

  async convertDocxToPdf(docxPath: string): Promise<Buffer> {
    try {
      const fullPath = path.join(process.cwd(), docxPath);
      
      // Check if file exists
      await fs.access(fullPath);
      
      // Use LibreOffice command-line tool to convert docx to pdf
      // This requires LibreOffice to be installed on the system
      const execAsync = promisify(exec);
      
      const pdfPath = fullPath.replace('.docx', '.pdf');
      const outputDir = path.dirname(fullPath);
      
      // LibreOffice command to convert docx to pdf
      // --headless: run without GUI
      // --convert-to pdf: convert to PDF
      // --outdir: output directory
      // Try both 'soffice' (common on Windows/Linux) and 'libreoffice' (common on Linux/Mac)
      const isWindows = process.platform === 'win32';
      
      // On Windows, try different possible paths for LibreOffice
      // Note: On Windows, use soffice.com instead of soffice.exe for better CLI compatibility
      const commands: string[] = [];
      if (isWindows) {
        // Common Windows installation paths - try .com first (recommended for Windows CLI)
        const possiblePaths = [
          'soffice.com', // If in PATH (recommended for Windows)
          'soffice', // If in PATH (fallback)
          '"C:\\Program Files\\LibreOffice\\program\\soffice.com"',
          '"C:\\Program Files\\LibreOffice\\program\\soffice.exe"',
          '"C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com"',
          '"C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe"',
        ];
        possiblePaths.forEach((cmd) => {
          commands.push(`${cmd} --headless --convert-to pdf --outdir "${outputDir}" "${fullPath}"`);
        });
      } else {
        // Linux/Mac - try both commands
        commands.push(
          `soffice --headless --convert-to pdf --outdir "${outputDir}" "${fullPath}"`,
          `libreoffice --headless --convert-to pdf --outdir "${outputDir}" "${fullPath}"`,
        );
      }
      
      let lastError: any = null;
      for (const command of commands) {
        try {
          await execAsync(command, { timeout: 30000 }); // 30 second timeout
          
          // Wait a bit for file system to sync
          await new Promise((resolve) => setTimeout(resolve, 500));
          
          // Check if PDF was created
          await fs.access(pdfPath);
          
          // Read and return PDF buffer
          const pdfBuffer = await fs.readFile(pdfPath);
          
          // Clean up temporary PDF file
          await fs.unlink(pdfPath).catch(() => {
            // Ignore cleanup errors
          });
          
          return pdfBuffer;
        } catch (execError: any) {
          lastError = execError;
          // If command not found, try next command
          if (execError.code === 'ENOENT' || execError.message.includes('not found') || execError.message.includes('cannot find')) {
            continue;
          }
          // Log the error for debugging
          console.error(`PDF conversion attempt failed: ${command}`, execError.message);
          // For other errors, break and throw
          break;
        }
      }
      
      // If all commands failed, throw a helpful error
      throw new BadRequestException(
        'PDF conversion requires LibreOffice to be installed. ' +
        'Please install LibreOffice (https://www.libreoffice.org/) or download the .docx file instead. ' +
        `Error: ${lastError?.message || 'Unknown error'}`
      );
    } catch (error: any) {
      if (error.code === 'ENOENT') {
        throw new BadRequestException(`File not found: ${docxPath}`);
      }
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException(`Failed to convert to PDF: ${error.message}`);
    }
  }

  async generateCoverLetterDocx(text: string): Promise<Buffer> {
    return this.docxService.createDocxBufferFromPlainText(text);
  }

  async generateCoverLetterPdf(text: string): Promise<Buffer> {
    const docxBuffer = await this.docxService.createDocxBufferFromPlainText(text);
    const tempFilename = `cover-letter-${Date.now()}.docx`;
    const tempFilepath = path.join(this.generatedDir, tempFilename);
    await fs.writeFile(tempFilepath, docxBuffer);
    try {
      return await this.convertDocxToPdf(`/generated/${tempFilename}`);
    } finally {
      await fs.unlink(tempFilepath).catch(() => {});
    }
  }
}

