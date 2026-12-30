import unittest

from utils.preprocessing import classify_parameter


class ReportReferenceInterpretationTests(unittest.TestCase):
    def test_missing_report_range_is_not_treated_as_normal(self):
        result = classify_parameter("Hemoglobin", 14.0, "g/dL")
        self.assertEqual(result["status"], "unable_to_interpret")
        self.assertIsNone(result["referenceSource"])
        self.assertIsNone(result["refMin"])
        self.assertIsNone(result["refMax"])

    def test_printed_one_sided_range_is_used_without_inventing_a_lower_limit(self):
        result = classify_parameter("WBC", 12.0, "K/uL", ref_max=11.0)
        self.assertEqual(result["status"], "high")
        self.assertEqual(result["referenceSource"], "laboratory_report")
        self.assertIsNone(result["refMin"])
        self.assertEqual(result["refMax"], 11.0)

    def test_inverted_report_range_is_uninterpretable(self):
        result = classify_parameter("Platelets", 200.0, "K/uL", ref_min=450.0, ref_max=150.0)
        self.assertEqual(result["status"], "unable_to_interpret")
        self.assertIsNone(result["referenceSource"])


class ReportLimitTests(unittest.TestCase):
    def interpret(self, line):
        from routes.report import _extract_parameters
        return _extract_parameters(None, direct_text=line)[0]

    def test_boundaries_and_censored_measurements(self):
        for value, interval, expected in [
            ("0.4", "0.4-4.0", "normal"), ("4.00", "0.4–4", "normal"),
            ("4", "<4", "high"), ("4", "≤4", "normal"),
            (".4", ">0.4", "low"), (".4", "≥0.40", "normal"),
            ("4", ">=0.4 and <4", "high"), ("0.4", ">0.4 - ≤4", "low"),
            ("<0.4", "0.4-4", "low"), ("≤0.4", "0.4-4", "unable_to_interpret"),
            (">4", "0.4-4", "high"), ("≥4", "0.4-4", "unable_to_interpret"),
            ("< 4", "<4", "normal"), ("<=4", "<4", "unable_to_interpret"),
            (">=4", "≥4", "normal"), (">2", "0.4-4", "unable_to_interpret"),
            ("0.04", "0.4-4", "low"), ("3.9999", "<4", "normal"),
        ]:
            with self.subTest(value=value, interval=interval):
                row = self.interpret(f"TSH {value} mIU/L {interval}")
                self.assertEqual(row["status"], expected)
                self.assertEqual(row["originalExtraction"]["rawValue"], value)
                self.assertEqual(row["originalExtraction"]["rawReference"], interval)

    def test_comparisons_preserve_units_and_decimal_text(self):
        cases = [
            ("TSH 4.00 µIU/mL 0.4-4 mIU/L", "normal"),
            ("TSH 4001 μIU/L 0.4-4 mIU/L", "high"),
            ("TSH 0.004 mIU/mL ≤4 mIU/L", "normal"),
            ("Glucose 5.00 mmol/L 70-90 mg/dL", "normal"),
            ("Glucose >90 mg/dL ≤5 mmol/L", "high"),
            ("Haemoglobin 119 g/L 12-16 g/dL", "low"),
            ("Haemoglobin 12.0 g/dL 120-160 g/L", "normal"),
            ("Creatinine 88.4 µmol/L ≤1 mg/dL", "normal"),
            ("WBC 4500 /µL 4-11 K/µL", "normal"),
            ("HbA1c 5.7 % <5.7", "high"),
        ]
        for line, status in cases:
            with self.subTest(line=line):
                row = self.interpret(line)
                self.assertEqual(row["status"], status)
                self.assertEqual(row["rawValue"], line.split()[1])
                self.assertEqual(row["unit"], line.split()[2])
                self.assertEqual(row["value"], row["originalExtraction"]["value"])

    def test_missing_incompatible_and_ambiguous_data(self):
        for line in [
            "TSH 1.2 mg/dL 0.4-4", "Glucose 100 g/dL 70-110", "Hemoglobin 15 mmol/L 12-16",
            "TSH 1.2 mIU/L 0.4-4 ng/mL", "Glucose 95 mg/dL", "TSH 0.4 0.2-4",
            "Glucose 96 mg/dL 110-70", "Glucose 90 mg/dL 70 110", "Glucose 90 mg/dL 70-110 120-140",
            "TSH 2.5 mIU/L 0.4-4\nTSH <2.5 mIU/L 0.4-4",
            "TSH 4 mIU/L ≤4\nTSH 4 mIU/L <4",
        ]:
            with self.subTest(line=line):
                self.assertEqual(self.interpret(line)["status"], "unable_to_interpret")

    def test_spatial_operators_and_low_confidence(self):
        from routes.report import _parse_spatial_rows, _uncertain_fields_for_item
        words = [(x, 10, x+30, 20, label, 99) for x, label in
                 [(10, "Test"), (150, "Result"), (300, "Unit"), (450, "Range")]]
        words.extend((x, 50, x+20, 60, token, score) for x, token, score in [
            (10, "TSH", 99), (150, "<", 21), (175, "0.40", 99), (300, "mIU/L", 99),
            (450, "≥", 95), (475, "0.4", 99)])
        row = _parse_spatial_rows(words)[0]
        self.assertEqual((row["valueOperator"], row["refMinOperator"]), ("<", "≥"))
        self.assertIn("value", _uncertain_fields_for_item(row))


if __name__ == "__main__":
    unittest.main()
