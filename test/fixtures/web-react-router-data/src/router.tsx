import { createBrowserRouter } from 'react-router-dom';
import Root from './routes/Root';
import InvoiceList from './routes/InvoiceList';
import InvoiceDetail from './routes/InvoiceDetail';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Root />,
    children: [
      { index: true, element: <InvoiceList /> },
      { path: 'invoices/:id', element: <InvoiceDetail /> },
      { path: 'clients', lazy: () => import('./routes/Clients') },
    ],
  },
]);
