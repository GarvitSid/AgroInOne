import React, { useState, useEffect } from 'react';
import Container from 'react-bootstrap/Container';
import { Alert, Spinner } from 'react-bootstrap';
import './helpdesk.css';
import Helpdeskcard from './Helpdeskcard';
import { helpdeskService } from '../api/axiosConfig';

export default function Helpdesk() {
  const [query, setQuery] = useState('');
  const [allData, setAllData] = useState([]);
  const [filteredData, setFilteredData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    const fetchData = async () => {
      try {
        setError('');
        const response = await helpdeskService.getAll();
        const data = Array.isArray(response.data) ? response.data : [];
        if (mounted) {
          setAllData(data);
          setFilteredData(data);
        }
      } catch (err) {
        console.error('Failed to load helpdesk data:', err);
        if (mounted) {
          setAllData([]);
          setFilteredData([]);
          setError('Unable to load helpdesk articles right now. Please try again later.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    fetchData();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      setFilteredData(allData);
      return;
    }
    const filtered = allData.filter((item) =>
      (item.title || '').toLowerCase().includes(q) ||
      (item.description || '').toLowerCase().includes(q) ||
      (item.state || '').toLowerCase().includes(q)
    );
    setFilteredData(filtered);
  }, [query, allData]);

  const handleChange = (event) => {
    setQuery(event.target.value);
  };

  if (loading) {
    return (
      <Container className="text-center py-5">
        <Spinner animation="border" variant="success" role="status" />
        <p className="mt-3 text-muted">Loading helpdesk articles...</p>
      </Container>
    );
  }

  return (
    <div className="helpdesk-page">
      <Container className="my-3">
        {error && (
          <Alert variant="warning" className="border-0 shadow-sm rounded-3 mb-3">
            {error}
          </Alert>
        )}

        <div className="search">
          <div className="row">
            <div className="col">
              <div className="search-1">
                <input
                  id="helpdesk-search"
                  aria-label="Search helpdesk knowledge base"
                  onChange={handleChange}
                  type="text"
                  placeholder="Search knowledge base..."
                  value={query}
                />
              </div>
            </div>
          </div>
        </div>
        <div className="d-flex justify-content-center mt-2">
          <small className="text-muted">Showing {filteredData.length} result{filteredData.length !== 1 ? 's' : ''}</small>
        </div>
        <br />
        <div className="helpdesk-container">
          {filteredData.length > 0 ? (
            filteredData.map((item) => (
              <Helpdeskcard key={item.id} data={item} query={query} />
            ))
          ) : (
            !error && <p className="text-muted">No matching articles. Try different keywords.</p>
          )}
        </div>
      </Container>
    </div>
  );
}
