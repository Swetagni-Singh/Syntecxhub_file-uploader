require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const { GridFsStorage } = require('multer-gridfs-storage');
const crypto = require('crypto');
const path = require('path');

const app = express();

// Middleware
app.use(express.json());

// 1. Database Connection & GridFS Setup
// Replace with your actual MongoDB URI
const mongoURI = process.env.MONGO_URI || 'mongodb://localhost:27017/file_uploads_db';

// Create a generic connection
const conn = mongoose.createConnection(mongoURI);

let gfs;
let gridfsBucket;

conn.once('open', () => {
  // Initialize Stream
  gridfsBucket = new mongoose.mongo.GridFSBucket(conn.db, {
    bucketName: 'uploads'
  });
  console.log('✅ Connected to MongoDB & GridFS Initialized');
});

// 2. Storage Engine Configuration
const storage = new GridFsStorage({
  url: mongoURI,
  file: (req, file) => {
    return new Promise((resolve, reject) => {
      // Generate a unique filename using crypto
      crypto.randomBytes(16, (err, buf) => {
        if (err) {
          return reject(err);
        }
        const filename = buf.toString('hex') + path.extname(file.originalname);
        const fileInfo = {
          filename: filename,
          bucketName: 'uploads' // Must match the collection name used in GridFSBucket
        };
        resolve(fileInfo);
      });
    });
  }
});

// Initialize Multer with the storage engine
// Add file size limit (e.g., 10MB) and filter if necessary
const upload = multer({ 
    storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// 3. API Routes

// @route POST /upload
// @desc  Uploads file to DB
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded or file validation failed' });
  }
  res.status(201).json({ 
    message: 'File uploaded successfully', 
    file: req.file 
  });
});

// @route GET /files/:filename
// @desc  Download/Stream file
app.get('/files/:filename', async (req, res) => {
  try {
    const file = await conn.db.collection('uploads.files').findOne({ filename: req.params.filename });
    
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Check if it is an image or other type (Optional Content-Type handling)
    res.set('Content-Type', file.contentType);

    // Create a read stream from the bucket and pipe it to the response
    const readStream = gridfsBucket.openDownloadStreamByName(req.params.filename);
    readStream.pipe(res);

    readStream.on('error', (err) => {
      res.status(500).json({ error: 'Error streaming file' });
    });

  } catch (err) {
    res.status(500).json({ error: 'Server Error', details: err.message });
  }
});

// @route GET /files/info/:filename
// @desc  Get just the file metadata (JSON)
app.get('/files/info/:filename', async (req, res) => {
  try {
    const file = await conn.db.collection('uploads.files').findOne({ filename: req.params.filename });
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    res.json(file);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// @route DELETE /files/:id
// @desc  Delete file by ObjectId
app.delete('/files/:id', async (req, res) => {
  try {
    const obj_id = new mongoose.Types.ObjectId(req.params.id);
    
    // Check if file exists first
    const file = await conn.db.collection('uploads.files').findOne({ _id: obj_id });
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    await gridfsBucket.delete(obj_id);
    res.json({ message: 'File deleted successfully' });

  } catch (err) {
    res.status(500).json({ error: 'Invalid ID or Server Error', details: err.message });
  }
});

// Start Server
const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`🚀 Server started on port ${port}`));