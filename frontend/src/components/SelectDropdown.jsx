import React, { useEffect, useMemo, useState } from 'react';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Alert from 'react-bootstrap/Alert';
import Spinner from 'react-bootstrap/Spinner';
import TotalSchemeCard from "./TotalSchemeCard";
import { schemesService } from '../api/axiosConfig';
import './Selectstyle.css';

export default function SelectDropdown() {
  const [selectedState, setSelectedState] = useState('All India');
  const [schemes, setSchemes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;

    const loadSchemes = async () => {
      try {
        setError('');
        const response = await schemesService.getAll();
        if (mounted) {
          setSchemes(Array.isArray(response.data) ? response.data : []);
        }
      } catch (err) {
        console.error('Failed to load schemes:', err);
        if (mounted) {
          setSchemes([]);
          setError('Unable to load government schemes right now. Please try again shortly.');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    loadSchemes();

    return () => {
      mounted = false;
    };
  }, []);

  // derive unique states dynamically from data
  const states = useMemo(() => {
    const s = new Set(['All India', ...schemes.map((d) => d.State).filter(Boolean)]);
    return Array.from(s).sort();
  }, [schemes]);

  // Memoized filtered & deduplicated data (always includes All India schemes, preferring state entry if repeated)
  const schemeData = useMemo(() => {
    const selected = (selectedState || '').trim().toLowerCase();
    const stateMatches = [];
    const nationalMatches = [];

    for (const item of schemes) {
      const stateStr = (item.State || '').trim().toLowerCase();
      if (stateStr === 'all india') {
        nationalMatches.push(item);
      } else if (selected && selected !== 'all india' && stateStr === selected) {
        stateMatches.push(item);
      }
    }

    const ordered = selected === 'all india' || !selected
      ? nationalMatches
      : [...stateMatches, ...nationalMatches];

    const seenNames = new Set();
    return ordered.filter((item) => {
      const key = (item.Scheme_Name || '')
        .replace(/sinchayee/gi, 'sinchai')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      if (!key || seenNames.has(key)) return false;
      seenNames.add(key);
      return true;
    });
  }, [schemes, selectedState]);

  const handleChange = (event) => {
    setSelectedState(event.target.value);
  };

  return (
    <Container className="scheme-page">
      <Row className="justify-content-center mb-4">
        <Col lg={8}>
          <div className="scheme-filter-card p-3 p-md-4">
            <Row className="align-items-center g-3">
              <Col md={7}>
                <p className="text-uppercase text-muted fw-semibold mb-1 small">Government Schemes</p>
                <h1 className="scheme-heading mb-2">Find schemes by state</h1>
                <p className="text-muted mb-0">
                  Browse state and All-India agricultural support programs with eligibility details.
                </p>
              </Col>
              <Col md={5}>
                <select
                  id="schemeStateSelect"
                  name="state"
                  onChange={handleChange}
                  className="form-select py-3 select-heading"
                  value={selectedState}
                  disabled={loading}
                  aria-label="Filter government schemes by state"
                >
                  <option value="" disabled hidden>{loading ? 'Loading states...' : 'Select State'}</option>
                  {states.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </Col>
            </Row>
          </div>
        </Col>
      </Row>

      {error && (
        <Row className="justify-content-center mb-4">
          <Col lg={8}>
            <Alert variant="warning" className="border-0 shadow-sm rounded-3 mb-0">
              {error}
            </Alert>
          </Col>
        </Row>
      )}

      {loading ? (
        <div className="text-center py-5">
          <Spinner animation="border" variant="success" role="status" />
          <p className="mt-3 text-muted">Loading government schemes...</p>
        </div>
      ) : (
        <TotalSchemeCard state={selectedState} data={schemeData} />
      )}
    </Container>
  );
}
