<?php

namespace App\Services;

use App\Rules\ValidAadhaar;
use Carbon\Carbon;
use DOMDocument;
use DOMElement;
use DOMXPath;
use RobRichards\XMLSecLibs\XMLSecurityDSig;
use RobRichards\XMLSecLibs\XMLSecurityKey;
use ZipArchive;

class AadhaarOfflineVerificationService
{
    private const XMLDSIG_NS = 'http://www.w3.org/2000/09/xmldsig#';

    /**
     * Verify a UIDAI Offline e-KYC upload (share-code protected ZIP, or extracted XML).
     *
     * @return array<string, mixed>
     */
    public function verifyFile($file, string $shareCode, ?string $expectedAadhaarNumber = null): array
    {
        $path = is_string($file) ? $file : $file->getRealPath();
        $originalName = is_string($file) ? $file : $file->getClientOriginalName();
        $ext = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));

        if ($ext === 'xml') {
            $xml = @file_get_contents($path);
            if ($xml === false || $xml === '') {
                return $this->failure('Unable to read the uploaded XML file.');
            }

            return $this->verifyXml($xml, $shareCode, $expectedAadhaarNumber);
        }

        return $this->verifyZip($path, $shareCode, $expectedAadhaarNumber);
    }

    /**
     * Verify a UIDAI Offline e-KYC ZIP archive using the resident's Share Code.
     *
     * @return array<string, mixed>
     */
    public function verifyZip(string $zipPath, string $shareCode, ?string $expectedAadhaarNumber = null): array
    {
        $shareCode = trim($shareCode);
        if (!preg_match('/^\d{4}$/', $shareCode)) {
            return $this->failure('Share Code must be exactly 4 digits.');
        }

        if (!is_file($zipPath) || !is_readable($zipPath)) {
            return $this->failure('The uploaded Offline e-KYC ZIP could not be read.');
        }

        $maxZipBytes = (int) config('aadhaar.offline.max_zip_bytes', 5 * 1024 * 1024);
        if (filesize($zipPath) > $maxZipBytes) {
            return $this->failure('The Offline e-KYC ZIP file is too large (maximum 5 MB).');
        }

        $zip = new ZipArchive();
        $opened = $zip->open($zipPath);
        if ($opened !== true) {
            return $this->failure('The uploaded file is not a valid ZIP archive. Upload the exact .zip file downloaded from myaadhaar.uidai.gov.in.');
        }

        try {
            $xmlEntries = [];
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $stat = $zip->statIndex($i);
                if (!is_array($stat)) {
                    continue;
                }
                $name = (string) $stat['name'];
                if (str_ends_with($name, '/') || str_ends_with($name, '\\')) {
                    continue;
                }
                if (strtolower(pathinfo($name, PATHINFO_EXTENSION)) === 'xml') {
                    $xmlEntries[] = $stat;
                }
            }

            if (count($xmlEntries) !== 1) {
                return $this->failure('The ZIP must contain exactly one UIDAI Offline e-KYC XML file.');
            }

            $entry = $xmlEntries[0];
            $maxXmlBytes = (int) config('aadhaar.offline.max_xml_bytes', 5 * 1024 * 1024);
            if ((int) $entry['size'] <= 0 || (int) $entry['size'] > $maxXmlBytes) {
                return $this->failure('The XML inside the ZIP has an invalid size.');
            }

            $zip->setPassword($shareCode);
            $xml = $zip->getFromIndex((int) $entry['index']);

            if ($xml === false || $xml === '') {
                return $this->failure('Could not open the ZIP with that Share Code. Please check the 4-digit Share Code you set on myaadhaar.uidai.gov.in.');
            }

            return $this->verifyXml($xml, $shareCode, $expectedAadhaarNumber);
        } finally {
            $zip->close();
        }
    }

    /**
     * Parse and cryptographically verify a UIDAI Offline e-KYC XML string.
     *
     * @return array<string, mixed>
     */
    public function verifyXml(string $xml, string $shareCode, ?string $expectedAadhaarNumber = null): array
    {
        $shareCode = trim($shareCode);
        if (!preg_match('/^\d{4}$/', $shareCode)) {
            return $this->failure('Share Code must be exactly 4 digits.');
        }

        $maxXmlBytes = (int) config('aadhaar.offline.max_xml_bytes', 5 * 1024 * 1024);
        if ($xml === '' || strlen($xml) > $maxXmlBytes) {
            return $this->failure('The XML file is empty or too large.');
        }

        // Block XXE / entity expansion payloads outright.
        if (stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
            return $this->failure('The XML file contains a disallowed DOCTYPE/ENTITY declaration.');
        }

        $previous = libxml_use_internal_errors(true);
        $dom = new DOMDocument('1.0', 'UTF-8');
        $dom->preserveWhiteSpace = true;
        $dom->formatOutput = false;
        $dom->resolveExternals = false;
        $dom->substituteEntities = false;
        $loaded = $dom->loadXML($xml, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        if (!$loaded || !$dom->documentElement) {
            return $this->failure('The file does not contain a valid XML document.');
        }

        $root = $dom->documentElement;
        if ($root->localName !== 'OfflinePaperlessKyc') {
            return $this->failure('This is not a UIDAI Offline e-KYC XML document (root element must be OfflinePaperlessKyc).');
        }

        $xpath = new DOMXPath($dom);
        $xpath->registerNamespace('ds', self::XMLDSIG_NS);

        // Locate UidData under the root, then Poi, Poa, Pht strictly inside UidData.
        $uidData = $this->firstElementByLocalName($root, 'UidData');
        $poi = $uidData ? $this->firstElementByLocalName($uidData, 'Poi') : null;
        $poa = $uidData ? $this->firstElementByLocalName($uidData, 'Poa') : null;
        $pht = $uidData ? $this->firstElementByLocalName($uidData, 'Pht') : null;

        if (!$uidData || !$poi) {
            return $this->failure('The XML is missing UidData/Poi details.');
        }

        // Reference ID starts with last 4 digits of Aadhaar + 14-digit IST timestamp.
        $referenceId = trim($root->getAttribute('referenceId'));
        $lastFour = '';
        $generatedAt = null;

        if (preg_match('/^(\d{4})(\d{14})/', $referenceId, $m)) {
            $lastFour = $m[1];
            $generatedAt = $this->parseReferenceTimestamp($m[2]);
        } elseif (preg_match('/^(\d{4})/', $referenceId, $m)) {
            $lastFour = $m[1];
        }

        if ($lastFour === '') {
            $uidAttr = preg_replace('/\D/', '', (string) $uidData->getAttribute('uid'));
            if (strlen($uidAttr) >= 4) {
                $lastFour = substr($uidAttr, -4);
            }
        }

        if ($lastFour === '') {
            return $this->failure('Unable to read the Aadhaar reference digits from the XML.');
        }

        // If a 12-digit Aadhaar number is supplied, validate it and match last 4 digits.
        $cleanExpectedNumber = null;
        if ($expectedAadhaarNumber !== null && trim($expectedAadhaarNumber) !== '') {
            $cleanExpectedNumber = preg_replace('/[\s-]+/', '', trim($expectedAadhaarNumber));
            if (!ValidAadhaar::isValid($cleanExpectedNumber)) {
                return $this->failure('The entered Aadhaar number is not a valid 12-digit number.');
            }
            if (substr($cleanExpectedNumber, -4) !== $lastFour) {
                return $this->failure("The entered Aadhaar number does not match this UIDAI Offline e-KYC file (last 4 digits should be {$lastFour}).");
            }
        }

        // Verify UIDAI digital signature.
        if (config('aadhaar.offline.verify_signature', true)) {
            $signatureError = $this->verifySignature($dom, $root, $xpath);
            if ($signatureError !== null) {
                return $this->failure($signatureError);
            }
        }

        // Freshness check (age of the file download).
        $maxAgeDays = (int) config('aadhaar.offline.max_age_days', 30);
        if ($generatedAt && $maxAgeDays > 0) {
            $nowIst = now('Asia/Kolkata');
            $ageHours = ($nowIst->getTimestamp() - $generatedAt->getTimestamp()) / 3600;

            if ($ageHours < -24) {
                return $this->failure('The Offline e-KYC file timestamp is in the future. Please check the server clock.');
            }
            if ($ageHours > ($maxAgeDays * 24)) {
                return $this->failure("This Offline e-KYC file is older than {$maxAgeDays} days. Please download a fresh Offline e-KYC ZIP from myaadhaar.uidai.gov.in and try again.");
            }
        }

        $name = trim((string) ($poi->getAttribute('name') ?: $this->childText($poi, 'name')));
        $dobRaw = trim((string) ($poi->getAttribute('dob') ?: $this->childText($poi, 'dob')));
        $dob = $this->parseDob($dobRaw);

        $genderRaw = strtoupper(trim((string) ($poi->getAttribute('gender') ?: $this->childText($poi, 'gender'))));
        $genderMap = [
            'M' => 'Male', 'MALE' => 'Male',
            'F' => 'Female', 'FEMALE' => 'Female',
            'T' => 'Other', 'O' => 'Other', 'TRANSGENDER' => 'Other', 'OTHER' => 'Other',
        ];
        $gender = $genderMap[$genderRaw] ?? null;

        $address = $poa ? $this->formatAddress($poa) : null;

        $photoBase64 = $pht ? preg_replace('/\s+/', '', $pht->textContent) : null;

        return [
            'verified' => true,
            'provider' => 'uidai_offline',
            'method' => 'UIDAI Offline e-KYC (digital signature verified)',
            'message' => 'Aadhaar verified successfully using UIDAI Offline e-KYC.',
            'name' => $name !== '' ? $name : null,
            'dob' => $dob,
            'gender' => $gender,
            'address' => $address,
            'last_four' => $lastFour,
            'masked_aadhaar' => 'XXXX XXXX ' . $lastFour,
            'reference_id' => $referenceId,
            'generated_at' => $generatedAt?->toIso8601String(),
            'photo_base64' => $photoBase64 !== '' ? $photoBase64 : null,
        ];
    }

    private function verifySignature(DOMDocument $dom, DOMElement $root, DOMXPath $xpath): ?string
    {
        $sigNodes = $xpath->query('//ds:Signature');
        if ($sigNodes === false || $sigNodes->length !== 1) {
            return 'The XML does not contain exactly one digital signature.';
        }

        $sigNode = $sigNodes->item(0);
        if (!$sigNode instanceof DOMElement || !$sigNode->parentNode || !$sigNode->parentNode->isSameNode($root)) {
            return 'The signature is not attached directly to the UIDAI Offline e-KYC root element.';
        }

        $refNodes = $xpath->query('./ds:SignedInfo/ds:Reference', $sigNode);
        if ($refNodes === false || $refNodes->length !== 1) {
            return 'The XML signature must contain exactly one reference.';
        }

        $refNode = $refNodes->item(0);
        if (!$refNode instanceof DOMElement || $refNode->getAttribute('URI') !== '') {
            return 'The XML signature reference does not cover the whole document (expected URI="").';
        }

        $methodNodes = $xpath->query('./ds:SignedInfo/ds:SignatureMethod/@Algorithm', $sigNode);
        $sigMethod = ($methodNodes !== false && $methodNodes->length === 1) ? $methodNodes->item(0)->nodeValue : '';

        $allowedSigMethods = [
            XMLSecurityKey::RSA_SHA256,
            XMLSecurityKey::RSA_SHA512,
            XMLSecurityKey::RSA_SHA1, // Legacy UIDAI Offline e-KYC files
        ];
        if (!in_array($sigMethod, $allowedSigMethods, true)) {
            return 'Unsupported signature algorithm in Offline e-KYC XML.';
        }

        // Only allow standard enveloped-signature + XML canonicalization transforms
        // (never XPath/XSLT filters that could hide tampered content from the digest).
        $allowedC14nMethods = [
            XMLSecurityDSig::C14N,
            XMLSecurityDSig::C14N_COMMENTS,
            'http://www.w3.org/2006/12/xml-c14n11',
        ];
        $c14nNodes = $xpath->query('./ds:SignedInfo/ds:CanonicalizationMethod/@Algorithm', $sigNode);
        if ($c14nNodes === false || $c14nNodes->length !== 1 || !in_array($c14nNodes->item(0)->nodeValue, $allowedC14nMethods, true)) {
            return 'Unsupported canonicalization method in Offline e-KYC XML.';
        }

        $transformNodes = $xpath->query('./ds:SignedInfo/ds:Reference/ds:Transforms/ds:Transform/@Algorithm', $sigNode);
        if ($transformNodes !== false) {
            foreach ($transformNodes as $transformNode) {
                $alg = $transformNode->nodeValue;
                if ($alg !== XMLSecurityDSig::ENVELOPED && !in_array($alg, $allowedC14nMethods, true)) {
                    return 'Unsupported XML signature transform in Offline e-KYC XML.';
                }
            }
        }

        $certificates = $this->loadTrustedCertificates();
        if (empty($certificates)) {
            return 'No UIDAI public certificate found. Ensure a UIDAI Offline e-KYC .cer certificate is available (resources/certificates or AADHAAR_OFFLINE_CERTIFICATES).';
        }

        foreach ($certificates as $certPem) {
            try {
                $key = new XMLSecurityKey($sigMethod, ['type' => 'public']);
                // Load pinned public certificate; never use KeyInfo embedded in the XML.
                $key->loadKey($certPem, false, true);

                $dsig = new XMLSecurityDSig();
                $dsig->allowedSignatureAlgorithms = $allowedSigMethods;
                $dsig->allowedDigestAlgorithms = [
                    XMLSecurityDSig::SHA256,
                    XMLSecurityDSig::SHA512,
                    XMLSecurityDSig::SHA1,
                ];

                $validatedNodes = $dsig->verifyDocument($key, $dom) ?: [];

                // Ensure the validated signature covers the document root (URI="").
                foreach ($validatedNodes as $node) {
                    if ($node instanceof DOMDocument && $node->documentElement && $node->documentElement->isSameNode($root)) {
                        return null;
                    }
                    if ($node instanceof DOMElement && $node->isSameNode($root)) {
                        return null;
                    }
                }
            } catch (\Throwable) {
                // Try next trusted certificate.
                continue;
            }
        }

        return 'UIDAI digital signature verification failed. The file may be modified/corrupt, or UIDAI has rotated its signing certificate. Download the latest UIDAI Offline public certificate from uidai.gov.in (Data & Downloads) and add it to AADHAAR_OFFLINE_CERTIFICATES.';
    }

    /**
     * @return string[] PEM-encoded certificates.
     */
    private function loadTrustedCertificates(): array
    {
        $files = array_merge(
            glob(resource_path('certificates/*.cer')) ?: [],
            glob(resource_path('certificates/*.pem')) ?: [],
            (array) config('aadhaar.offline.certificates', [])
        );

        $certificates = [];
        foreach (array_unique($files) as $path) {
            if (!is_string($path) || !is_file($path) || !is_readable($path)) {
                continue;
            }
            $contents = trim((string) file_get_contents($path));
            if ($contents === '') {
                continue;
            }
            $certificates[] = $this->toPem($contents);
        }

        return $certificates;
    }

    private function toPem(string $contents): string
    {
        if (strpos($contents, '-----BEGIN CERTIFICATE-----') !== false) {
            return $contents;
        }

        // Assume DER-encoded X.509 certificate.
        return "-----BEGIN CERTIFICATE-----\n"
            . chunk_split(base64_encode($contents), 64, "\n")
            . "-----END CERTIFICATE-----\n";
    }

    private function parseReferenceTimestamp(string $digits): ?Carbon
    {
        try {
            $dt = Carbon::createFromFormat('!YmdHis', $digits, 'Asia/Kolkata');
            return $dt ?: null;
        } catch (\Throwable) {
            return null;
        }
    }

    private function parseDob(string $dobRaw): ?string
    {
        if ($dobRaw === '') {
            return null;
        }
        foreach (['d-m-Y', 'Y-m-d', 'd/m/Y', 'Y/m/d'] as $format) {
            try {
                $dt = Carbon::createFromFormat('!' . $format, $dobRaw);
                if ($dt !== false) {
                    return $dt->format('Y-m-d');
                }
            } catch (\Throwable) {
                continue;
            }
        }
        return null;
    }

    private function formatAddress(DOMElement $poa): ?string
    {
        $parts = [];
        foreach (['careof', 'house', 'street', 'landmark', 'lm', 'loc', 'vtc', 'po', 'subdist', 'dist', 'state', 'country', 'pc'] as $attr) {
            $value = trim((string) $poa->getAttribute($attr));
            if ($value !== '') {
                $parts[] = $value;
            }
        }

        return $parts ? implode(', ', $parts) : null;
    }

    private function firstElementByLocalName(\DOMNode $parent, string $localName): ?DOMElement
    {
        foreach ($parent->getElementsByTagName('*') as $node) {
            if ($node instanceof DOMElement && $node->localName === $localName) {
                return $node;
            }
        }
        return null;
    }

    private function childText(DOMElement $parent, string $localName): string
    {
        foreach ($parent->childNodes as $child) {
            if ($child instanceof DOMElement && $child->localName === $localName) {
                return trim($child->textContent);
            }
        }
        return '';
    }

    private function failure(string $message): array
    {
        return [
            'verified' => false,
            'provider' => 'uidai_offline',
            'method' => 'UIDAI Offline e-KYC',
            'message' => $message,
            'name' => null,
            'dob' => null,
            'gender' => null,
            'address' => null,
            'last_four' => null,
            'masked_aadhaar' => null,
            'reference_id' => null,
            'generated_at' => null,
            'photo_base64' => null,
        ];
    }
}
