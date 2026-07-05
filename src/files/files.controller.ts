import {
  Controller,
  Post,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Body,
  Get,
  Query,
  Res,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { FilesService } from './files.service';
import { Response } from 'express';

@Controller('files')
@UseGuards(JwtAuthGuard)
export class FilesController {
  constructor(private filesService: FilesService) {}

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: any,
    @Body('type') type: 'original' | 'template',
  ) {
    if (!file) {
      throw new Error('No file uploaded');
    }

    const fileUrl = await this.filesService.saveFile(file, user.userId);
    return { url: fileUrl, type };
  }

  @Get('download')
  async downloadFile(
    @Query('path') filepath: string,
    @Res() res: Response,
    @Query('format') format?: string,
  ) {
    if (!filepath) {
      return res.status(400).json({ message: 'File path is required' });
    }
    
    try {
      const fullPath = filepath.startsWith('/') ? filepath : `/${filepath}`;
      
      // If format is pdf, convert docx to pdf
      if (format === 'pdf') {
        const pdfBuffer = await this.filesService.convertDocxToPdf(fullPath);
        const filename = fullPath.split('/').pop()?.replace('.docx', '.pdf') || 'file.pdf';
        
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', pdfBuffer.length.toString());
        res.send(pdfBuffer);
        return;
      }
      
      // Default: return docx file
      const buffer = await this.filesService.getFileBuffer(fullPath);
      const filename = fullPath.split('/').pop() || 'file.docx';
      
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', buffer.length.toString());
      res.send(buffer);
    } catch (error: any) {
      return res.status(400).json({ message: error.message || 'Failed to download file' });
    }
  }

  @Get('download-cover-letter')
  async downloadCoverLetter(
    @Query('text') text: string,
    @Res() res: Response,
    @Query('format') format?: string,
    @Query('filename') filename?: string,
  ) {
    if (!text) {
      return res.status(400).json({ message: 'Cover letter text is required' });
    }

    try {
      const fmt = (format || 'docx').toLowerCase();

      if (fmt === 'pdf') {
        const buffer = await this.filesService.generateCoverLetterPdf(text);
        const downloadFilename =
          filename?.replace(/\.(txt|docx)$/i, '.pdf') ||
          'cover-letter.pdf';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloadFilename}"`,
        );
        res.setHeader('Content-Length', buffer.length.toString());
        res.send(buffer);
        return;
      }

      if (fmt === 'txt') {
        const buffer = Buffer.from(text, 'utf-8');
        const downloadFilename = filename || 'cover-letter.txt';
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloadFilename}"`,
        );
        res.setHeader('Content-Length', buffer.length.toString());
        res.send(buffer);
        return;
      }

      const buffer = await this.filesService.generateCoverLetterDocx(text);
      const downloadFilename =
        filename?.replace(/\.(txt|pdf)$/i, '.docx') || 'cover-letter.docx';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${downloadFilename}"`,
      );
      res.setHeader('Content-Length', buffer.length.toString());
      res.send(buffer);
    } catch (error: any) {
      return res
        .status(400)
        .json({ message: error.message || 'Failed to download cover letter' });
    }
  }
}

