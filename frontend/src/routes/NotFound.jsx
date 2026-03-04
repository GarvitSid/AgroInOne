import React from 'react';
import { Container, Card, Button } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import NavBar from '../components/Navbar';

export default function NotFound() {
  return (
    <>
      <NavBar />
      <Container className="my-5 py-4">
        <Card className="border-0 shadow-sm rounded-4 p-4 p-md-5 text-center mx-auto bg-white" style={{ maxWidth: '620px' }}>
          <p className="text-uppercase text-success fw-bold small mb-2" style={{ letterSpacing: '0.08em' }}>
            Error 404
          </p>
          <h1 className="fw-bold mb-3">Page Not Found</h1>
          <p className="text-muted mb-4">
            The page you are looking for does not exist or has been moved. Explore AgroInOne services below.
          </p>
          <div className="d-flex flex-wrap justify-content-center gap-2">
            <Button as={Link} to="/" variant="success" className="px-4">
              Back to Home
            </Button>
            <Button as={Link} to="/predict/crop" variant="outline-success" className="px-4">
              Crop Advisory AI
            </Button>
            <Button as={Link} to="/schemes" variant="outline-success" className="px-4">
              Govt Schemes
            </Button>
          </div>
        </Card>
      </Container>
    </>
  );
}
