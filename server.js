// server.js
const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const multer = require('multer');
const csv = require('csv-parser');
const fs = require('fs');
const app = express();

// Railway 환경 변수에서 DB 접속 정보를 자동으로 가져옵니다.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

app.use(cors());
app.use(express.json());
const upload = multer({ dest: 'uploads/' });

// --- [핵심 기능 1] AI 자동 기장 로직 (규칙 기반 Mock AI) ---
const predictAccount = (description) => {
    description = description.toLowerCase();
    
    if (description.includes("스타벅스") || description.includes("카페")) {
        return { account: "접대비", dc: "D" };
    } else if (description.includes("주유") || description.includes("하이패스")) {
        return { account: "차량유지비", dc: "D" };
    } else if (description.includes("월세") || description.includes("임대료")) {
        return { account: "지급임차료", dc: "D" };
    } else if (description.includes("급여") || description.includes("인건비")) {
        return { account: "급여", dc: "D" };
    } else {
        return { account: "미분류비용", dc: "D" };
    }
};

// 1. CSV 파일 업로드 및 AI 자동 분류 API
app.post('/api/upload/:clientId', upload.single('file'), (req, res) => {
    const clientId = req.params.clientId;
    const results = [];

    if (!req.file) {
        return res.status(400).send("No file uploaded.");
    }

    fs.createReadStream(req.file.path)
        .pipe(csv())
        .on('data', (data) => {
            const prediction = predictAccount(data.Description || data.description || 'N/A'); 
            
            results.push({
                client_id: clientId,
                date: data.Date || '2025-01-01',
                description: data.Description || data.description, 
                amount: data.Amount || data.amount,
                suggested_account: prediction.account,
                suggested_dc: prediction.dc,          
                status: 'suggested'
            });
        })
        .on('end', async () => {
            try {
                // 임시 파일 삭제
                fs.unlinkSync(req.file.path); 
                res.status(200).json({ 
                    message: "Upload & AI Parsing Complete. Ready for confirmation.", 
                    transactions: results
                });
            } catch (err) {
                if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
                console.error(err);
                res.status(500).send("Database or Server Error");
            }
        });
});


// 2. 거래 내역 확정 API (이 API가 실제로 DB에 저장 및 상태를 변경해야 합니다. MVP 필수)
app.put('/api/transactions/:id/confirm', async (req, res) => {
    const { id } = req.params;
    const { confirmed_account, confirmed_dc } = req.body; 
    
    // DB 업데이트 로직 (Milestone 2 요구사항 충족)
    try {
        const result = await pool.query(
            `UPDATE transactions 
             SET confirmed_account = $1, confirmed_dc = $2, status = 'confirmed', updated_at = NOW() 
             WHERE id = $3 RETURNING *`,
            [confirmed_account, confirmed_dc, id]
        );
        if (result.rowCount === 0) {
            return res.status(404).send("Transaction not found.");
        }
        res.json({ success: true, message: "Transaction Confirmed", data: result.rows[0] });
    } catch (err) {
        res.status(500).send(err.message);
    }
});


// --- [핵심 기능 2] 재산세 시나리오 계산 API (Mock Calculation) ---
const calculateMockTax = (input) => {
    // MVP 데모를 위한 단순 계산식: (자산가치 - 공제액) * 세율 
    const assetValue = parseFloat(input.assetValue || 0);
    const exemption = parseFloat(input.exemption || 0);
    const taxRate = parseFloat(input.taxRate || 0.4); 
    
    const taxableBase = Math.max(0, assetValue - exemption);
    const calculatedTax = taxableBase * taxRate;
    
    return calculatedTax.toFixed(0); 
};

app.post('/api/tax-scenarios', async (req, res) => {
    const { client_id, plan1_input, plan2_input } = req.body;
    
    const tax1 = calculateMockTax(plan1_input);
    const tax2 = calculateMockTax(plan2_input);

    try {
        await pool.query(
            `INSERT INTO tax_scenarios (client_id, plan1_input, plan2_input, plan1_tax, plan2_tax)
             VALUES ($1, $2, $3, $4, $5)`,
            [client_id, JSON.stringify(plan1_input), JSON.stringify(plan2_input), tax1, tax2]
        );
        res.json({ 
            success: true, 
            plan1_tax: tax1, 
            plan2_tax: tax2,
            recommendation: tax1 > tax2 ? "Plan 2 (세액이 더 낮음) 추천" : "Plan 1 (세액이 더 낮음) 추천"
        });
    } catch (err) {
        res.status(500).send(err.message);
    }
});

app.get('/', (req, res) => {
    res.send("FinTech MVP Backend is running. Access API endpoints.");
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));